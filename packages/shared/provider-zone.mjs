/** The same source app can be built standalone or as a zone of Peebee Provider. */
export function withProviderZone(config, service) {
  const hosted = process.env.NEXT_PUBLIC_PROVIDER_SERVICE === service;
  if (!hosted) return config;
  return { ...config, basePath: `/${service}`, output:'standalone',
    async redirects() {
      const existing = config.redirects ? await config.redirects() : [];
      return service === 'gas' ? existing : [{source:`/${service}/login`, destination:`/login?next=/${service}`, permanent:false, basePath:false}, ...existing];
    },
    experimental: { ...config.experimental, serverActions: {
      ...config.experimental?.serverActions, allowedOrigins: ['provider.peebee.online', 'localhost:3014'],
    } },
  };
}
