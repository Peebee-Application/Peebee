-- Progressive project planning metadata; follows 0240, sandbox only until future release.
ALTER TABLE clarion_projects ADD COLUMN complexity TEXT NOT NULL DEFAULT 'simple' CHECK(complexity IN ('simple','collaborative','advanced'));
ALTER TABLE clarion_projects ADD COLUMN source_reference TEXT;
ALTER TABLE clarion_project_expenses ADD COLUMN quantity INTEGER;
ALTER TABLE clarion_project_expenses ADD COLUMN unit_price_ugx INTEGER;
ALTER TABLE clarion_project_expenses ADD COLUMN expense_date TEXT;
