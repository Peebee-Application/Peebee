-- Full withdrawal verification for Clarion & creator payouts:
-- supports Individual (NIN + phone in their names + proof of address)
-- and Company KYC (company name + URSB/TIN + registration document + rep NIN + phone + proof of address).
ALTER TABLE creator_kyc ADD COLUMN account_type TEXT NOT NULL DEFAULT 'individual';
ALTER TABLE creator_kyc ADD COLUMN phone_number TEXT;
ALTER TABLE creator_kyc ADD COLUMN proof_of_address_key TEXT;
ALTER TABLE creator_kyc ADD COLUMN company_name TEXT;
ALTER TABLE creator_kyc ADD COLUMN company_reg_number TEXT;
ALTER TABLE creator_kyc ADD COLUMN company_doc_key TEXT;
