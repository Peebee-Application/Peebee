import assert from "node:assert/strict";
import test from "node:test";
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

test("renders all 9 starter templates with exact A4 viewBox and valid XML header", () => {
  assert.equal(STARTER_CERTIFICATE_TEMPLATES.length, 9);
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
    assert.ok(svg.includes('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(svg.includes(`viewBox="0 0 ${A4_LANDSCAPE_VIEWBOX.width} ${A4_LANDSCAPE_VIEWBOX.height}"`));
    assert.ok(svg.includes(`width="${CERTIFICATE_RENDER_TIERS.preview.width}"`));
    assert.ok(svg.includes(`height="${CERTIFICATE_RENDER_TIERS.preview.height}"`));
    assert.ok(svg.includes("Jane Okello"));
  }
});

test("supports portrait orientation on heritage-minimal template", () => {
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
  assert.ok(svg.includes('viewBox="0 0 842 1190"'));
  assert.ok(svg.includes('width="2480" height="3508"'));
});

test("scales dimensions for 2K and 4K print downloads", () => {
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

  assert.ok(render2k.includes('width="2480" height="1754"'));
  assert.ok(render4k.includes('width="3508" height="2480"'));
});

test("escapes XML special characters and toggles PB watermark", () => {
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
  assert.ok(svg.includes("O&apos;Brien &lt;Admin&gt; &amp; &quot;Lead&quot;"));
  assert.ok(!svg.includes("POWERED BY PEEBEE LEARN"));
});

test("keeps legacy buildCertificateSvg backwards compatible", () => {
  const svg = buildCertificateSvg({
    learnerName: "David S.",
    courseTitle: "Intro to Accounting",
    creatorName: "Peebee Academy",
    scorePct: 88,
    rating: "Merit",
    issuedAt: "2027-01-02T00:00:00Z",
    verificationCode: "PB-TEST-1234",
  });
  assert.ok(svg.includes("David S."));
  assert.ok(svg.includes("PB-TEST-1234"));
  assert.ok(svg.includes("MERIT"));
});

test("interpolates merge tokens cleanly", () => {
  const text = interpolateCertificateCopy("Awarded to {{student_name}} for {{course_title}} ({{hours_completed}})", {
    student_name: "Sarah",
    course_title: "Python",
    hours_completed: "12h",
  });
  assert.equal(text, "Awarded to Sarah for Python (12h)");
});

test("builds a valid single-page A4 landscape PDF byte stream", () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdf = buildA4LandscapePdfFromJpeg(fakeJpeg, 3508, 2480);
  const header = new TextDecoder().decode(pdf.slice(0, 8));
  const body = new TextDecoder().decode(pdf);
  assert.equal(header, "%PDF-1.4");
  assert.ok(body.includes("/MediaBox [0 0 841.89 595.28]"));
  assert.ok(body.includes("/Width 3508 /Height 2480"));
  assert.ok(body.includes("%%EOF"));
});

test("embeds the exact same scannable QR path used on Exam Results", () => {
  const code = "PB-CERT-2027-000999";
  const verifyUrl = buildCertificateVerifyUrl(code);
  assert.equal(verifyUrl, "https://learn.peebee.online/verify/PB-CERT-2027-000999");
  assert.equal(codeFromScan(verifyUrl), code);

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
  assert.ok(svg.includes(`d="${expectedQr.path}"`));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
});
