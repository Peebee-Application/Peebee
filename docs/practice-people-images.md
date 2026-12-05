# Practice worker portraits

The 22 WebP portraits in `apps/customer/public/practice-people/` were generated with the built-in ImageGen tool on 5 December 2026. They illustrate fictional sample people only. Sixteen prompts depict adults aged 25–35, alongside six older workers.

The complete final prompt set is in [practice-people-prompts.json](practice-people-prompts.json). Original generated PNGs are retained outside the repository; the shipped copies are resized to fit 768 × 1024 and encoded as WebP at quality 82 (about 1.5 MB for the entire set).

`apps/customer/lib/practice-people.ts` maps the eight browser-local Hire samples, their eight server sandbox aliases, and the fourteen Entebbe practice workers to these assets. Exact IDs are required: names, occupations and arbitrary ID prefixes never select a portrait. An uploaded profile photo takes priority. Existing practice databases need no migration or reseeding.

The Hire home list, worker search results and worker profile hero all use the same portrait resolver. The images are served from the customer app's own origin, so browser-local practice remains isolated from the API and third-party image hosts.
