import { describe, expect, it } from "vitest";
import {
  A4_LANDSCAPE_VIEWBOX,
  CERTIFICATE_RENDER_TIERS,
  STARTER_CERTIFICATE_TEMPLATES,
  buildA4LandscapePdfFromJpeg,
  buildCertificateVerifyUrl,
  interpolateCertificateCopy,
} from "@peebee/shared";
import { codeFromScan, qrSvg } from "@peebee/shared/qr";
import { buildCertificateSvg, renderCertificateStudioSvg } from "./certificate-svg.js";

describe("certificate-svg A4 landscape engine", () => {
  it("renders all 9 starter templates with exact A4 viewBox and valid XML header", () => {
    expect(STARTER_CERTIFICATE_TEMPLATES.length).toBe(9);
    for (const preset of STARTER_CERTIFICATE_TEMPLATES) {
      const svg = renderCertificateStudioSvg({
        config: preset.defaultConfig,
        values: {
          student_name: "Jane Okello",
          course_title: "Applied Agribusiness & Value Chain Strategy in East Africa",
          school_name: "Makerere Digital Academy",
          completion_date: "2027-01-02",
          grade_or_score: "DISTINCTION · 94%",
          hours_completed: "24 Hours",
          certificate_id: "PB-CERT-2027-000142",
          rating_label: "Distinction",
          score_pct: 94,
        },
        quality: "preview",
      });
      expect(svg).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(svg).toContain(`viewBox="0 0 ${A4_LANDSCAPE_VIEWBOX.width} ${A4_LANDSCAPE_VIEWBOX.height}"`);
      expect(svg).toContain(`width="${CERTIFICATE_RENDER_TIERS.preview.width}"`);
      expect(svg).toContain(`height="${CERTIFICATE_RENDER_TIERS.preview.height}"`);
      expect(svg).toContain("Jane Okello");
    }
  });

  it("supports portrait orientation on heritage-minimal template", () => {
    const preset = STARTER_CERTIFICATE_TEMPLATES.find((t) => t.id === "heritage-minimal")!;
    const svg = renderCertificateStudioSvg({
      config: { ...preset.defaultConfig, orientation: "portrait" },
      values: {
        student_name: "Isabella Crawford",
        course_title: "Executive Leadership Program",
        school_name: "Sterling Academy",
        completion_date: "2027-01-02",
        certificate_id: "PB-CERT-2027-000501",
      },
      quality: "4k",
    });
    expect(svg).toContain('viewBox="0 0 842 1190"');
    expect(svg).toContain('width="2480" height="3508"');
  });

  it("scales dimensions for 2K and 4K print downloads", () => {
    const preset = STARTER_CERTIFICATE_TEMPLATES[0];
    const render2k = renderCertificateStudioSvg({
      config: preset.defaultConfig,
      values: {
        student_name: "Amina K.",
        course_title: "Solar Engineering",
        school_name: "Peebee Learn",
        completion_date: "2027-01-02",
        certificate_id: "PB-CERT-2027-000200",
      },
      quality: "2k",
    });
    const render4k = renderCertificateStudioSvg({
      config: preset.defaultConfig,
      values: {
        student_name: "Amina K.",
        course_title: "Solar Engineering",
        school_name: "Peebee Learn",
        completion_date: "2027-01-02",
        certificate_id: "PB-CERT-2027-000200",
      },
      quality: "4k",
    });

    expect(render2k).toContain('width="2480" height="1754"');
    expect(render4k).toContain('width="3508" height="2480"');
  });

  it("escapes XML special characters and toggles PB watermark", () => {
    const preset = STARTER_CERTIFICATE_TEMPLATES[1];
    const svg = renderCertificateStudioSvg({
      config: {
        ...preset.defaultConfig,
        toggles: { ...preset.defaultConfig.toggles, showPbWatermark: false },
      },
      values: {
        student_name: `O'Brien <Admin> & "Lead"`,
        course_title: "Security 101",
        school_name: "Kampala Tech",
        completion_date: "2027-01-02",
        certificate_id: "PB-CERT-2027-000300",
      },
    });
    expect(svg).toContain("O&apos;Brien &lt;Admin&gt; &amp; &quot;Lead&quot;");
    expect(svg).not.toContain("POWERED BY PEEBEE LEARN");
  });

  it("keeps legacy buildCertificateSvg backwards compatible", () => {
    const svg = buildCertificateSvg({
      learnerName: "David S.",
      courseTitle: "Intro to Accounting",
      creatorName: "Peebee Academy",
      scorePct: 88,
      rating: "Merit",
      issuedAt: "2027-01-02T00:00:00Z",
      verificationCode: "PB-TEST-1234",
    });
    expect(svg).toContain("David S.");
    expect(svg).toContain("PB-TEST-1234");
    expect(svg).toContain("MERIT");
  });

  it("interpolates merge tokens cleanly", () => {
    const text = interpolateCertificateCopy("Awarded to {{student_name}} for {{course_title}} ({{hours_completed}})", {
      student_name: "Sarah",
      course_title: "Python",
      hours_completed: "12h",
    });
    expect(text).toBe("Awarded to Sarah for Python (12h)");
  });

  it("builds a valid single-page A4 landscape PDF byte stream", () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdf = buildA4LandscapePdfFromJpeg(fakeJpeg, 3508, 2480);
    const header = new TextDecoder().decode(pdf.slice(0, 8));
    const body = new TextDecoder().decode(pdf);
    expect(header).toBe("%PDF-1.4");
    expect(body).toContain("/MediaBox [0 0 841.89 595.28]");
    expect(body).toContain("/Width 3508 /Height 2480");
    expect(body).toContain("%%EOF");
  });

  it("embeds the exact same scannable QR path used on Exam Results", () => {
    const code = "PB-CERT-2027-000999";
    const verifyUrl = buildCertificateVerifyUrl(code);
    expect(verifyUrl).toBe("https://learn.peebee.online/verify/PB-CERT-2027-000999");
    expect(codeFromScan(verifyUrl)).toBe(code);

    const expectedQr = qrSvg(verifyUrl);
    const svg = buildCertificateSvg({
      learnerName: "Grace N.",
      courseTitle: "FinTech Security",
      creatorName: "Peebee Academy",
      scorePct: 92,
      rating: "Distinction",
      issuedAt: "2027-01-02T00:00:00Z",
      verificationCode: code,
    });
    expect(svg).toContain(`d="${expectedQr.path}"`);
    expect(svg).toContain('shape-rendering="crispEdges"');
  });
});
