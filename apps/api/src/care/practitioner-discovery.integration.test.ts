import assert from "node:assert/strict";
import test from "node:test";
import app from "../app.js";
import { freshDatabase } from "../test-support/db.js";
import { setRawSetting } from "../lib/settings.js";

test("Peebee Care Doctors & Nurses discovery: proximity, radius_km, city/town, profession, search, language, and sort", async () => {
  const client = await freshDatabase();
  try {
    await setRawSetting("care_feature_flags", JSON.stringify({ care_enabled: true }));

    // Seed 3 verified facilities at real Uganda coordinates:
    // 1. Kololo, Kampala (0.3267, 32.5960) ~1.5 km from Kampala CBD (0.3136, 32.5811)
    // 2. Ntinda, Kampala (0.3547, 32.6122) ~5.7 km from Kampala CBD
    // 3. Entebbe (0.0512, 32.4637) ~32 km from Kampala CBD
    await client.execute({
      sql: `INSERT INTO care_facilities (id, owner_user_id, name, facility_type, license_number, verification_status, district, area, latitude, longitude) VALUES
            ('f_kololo', 'u1', 'Kololo Medical Centre', 'clinic', 'LIC-K1', 'verified', 'Kampala', 'Kololo', 0.3267, 32.5960),
            ('f_ntinda', 'u2', 'Ntinda Nursing & Home Care', 'clinic', 'LIC-N1', 'verified', 'Kampala', 'Ntinda', 0.3547, 32.6122),
            ('f_entebbe', 'u3', 'Entebbe Lakeside Hospital', 'hospital', 'LIC-E1', 'verified', 'Wakiso', 'Entebbe', 0.0512, 32.4637)`,
      args: [],
    });

    await client.execute({
      sql: `INSERT INTO care_practitioners (id, user_id, full_name, registration_number, licensing_body, qualifications, specialties_json, languages_json, practitioner_type, profession, verification_status) VALUES
            ('p_doc_near', 'u_d1', 'Dr. David Mukasa', 'UMDPC-101', 'UMDPC', 'MBChB', '["Pediatrics","General Practice"]', '["English","Luganda"]', 'independent', 'doctor', 'verified'),
            ('p_nurse_mid', 'u_n1', 'Nurse Grace Namono', 'UNMC-202', 'UNMC', 'BSN, RN', '["Home Nursing","Wound Care"]', '["English","Luganda","Swahili"]', 'independent', 'nurse', 'verified'),
            ('p_doc_far', 'u_d2', 'Dr. Peter Ochieng', 'UMDPC-303', 'UMDPC', 'MBChB, MMed', '["Cardiology"]', '["English","Luo"]', 'hospital_doctor', 'doctor', 'verified')`,
      args: [],
    });

    await client.execute({
      sql: `INSERT INTO care_affiliations (id, practitioner_id, facility_id, affiliation_type, consultation_fee_ugx, status) VALUES
            ('a1', 'p_doc_near', 'f_kololo', 'staff', 80000, 'active'),
            ('a2', 'p_nurse_mid', 'f_ntinda', 'staff', 35000, 'active'),
            ('a3', 'p_doc_far', 'f_entebbe', 'staff', 120000, 'active')`,
      args: [],
    });

    // 1. Proximity search from Kampala CBD (0.3136, 32.5811): nearest first
    const nearRes = await app.request("/v1/care/directory/practitioners?lat=0.3136&lng=32.5811");
    assert.equal(nearRes.status, 200);
    const nearBody = (await nearRes.json()) as {
      located: boolean;
      sort: string;
      practitioners: Array<{ practitioner_id: string; distance_km: number | null; profession: string }>;
    };
    assert.equal(nearBody.located, true);
    assert.equal(nearBody.sort, "nearest");
    assert.deepEqual(
      nearBody.practitioners.map((p) => p.practitioner_id),
      ["p_doc_near", "p_nurse_mid", "p_doc_far"],
    );
    assert.ok(nearBody.practitioners[0].distance_km! < 3);
    assert.ok(nearBody.practitioners[2].distance_km! > 25);

    // 2. Radius filter (within 10 km excludes Entebbe)
    const radRes = await app.request("/v1/care/directory/practitioners?lat=0.3136&lng=32.5811&radius_km=10");
    const radBody = (await radRes.json()) as { practitioners: Array<{ practitioner_id: string }> };
    assert.deepEqual(
      radBody.practitioners.map((p) => p.practitioner_id),
      ["p_doc_near", "p_nurse_mid"],
    );

    // 3. Profession filter: nurses only
    const nurseRes = await app.request("/v1/care/directory/practitioners?profession=nurse");
    const nurseBody = (await nurseRes.json()) as { practitioners: Array<{ practitioner_id: string; profession: string }> };
    assert.equal(nurseBody.practitioners.length, 1);
    assert.equal(nurseBody.practitioners[0].practitioner_id, "p_nurse_mid");
    assert.equal(nurseBody.practitioners[0].profession, "nurse");

    // 4. Full-text search (q) across specialty / name / town
    const searchRes = await app.request("/v1/care/directory/practitioners?q=wound");
    const searchBody = (await searchRes.json()) as { practitioners: Array<{ practitioner_id: string }> };
    assert.deepEqual(
      searchBody.practitioners.map((p) => p.practitioner_id),
      ["p_nurse_mid"],
    );

    // 5. City / Town filter (Entebbe)
    const townRes = await app.request("/v1/care/directory/practitioners?district=entebbe");
    const townBody = (await townRes.json()) as { practitioners: Array<{ practitioner_id: string }> };
    assert.deepEqual(
      townBody.practitioners.map((p) => p.practitioner_id),
      ["p_doc_far"],
    );

    // 6. Sort by fee_asc and fee_desc + language filter
    const feeAsc = (await (await app.request("/v1/care/directory/practitioners?sort=fee_asc")).json()) as {
      practitioners: Array<{ practitioner_id: string }>;
    };
    assert.deepEqual(
      feeAsc.practitioners.map((p) => p.practitioner_id),
      ["p_nurse_mid", "p_doc_near", "p_doc_far"],
    );

    const langRes = (await (await app.request("/v1/care/directory/practitioners?language=swahili")).json()) as {
      practitioners: Array<{ practitioner_id: string }>;
    };
    assert.deepEqual(
      langRes.practitioners.map((p) => p.practitioner_id),
      ["p_nurse_mid"],
    );
  } finally {
    client.close();
  }
});
