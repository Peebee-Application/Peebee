CREATE TABLE clarion_project_supplier_contracts (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), procurement_id TEXT NOT NULL UNIQUE REFERENCES clarion_project_procurements(id),
 quote_id TEXT NOT NULL UNIQUE REFERENCES clarion_project_quotes(id), payee_id TEXT NOT NULL REFERENCES users(id),
 category_id TEXT NOT NULL REFERENCES clarion_project_budget_categories(id), restriction TEXT NOT NULL,
 total_ugx INTEGER NOT NULL CHECK(total_ugx>0), terms TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 cancelled_at TEXT, cancellation_reason TEXT
);
CREATE TABLE clarion_project_supplier_installments (
 id TEXT PRIMARY KEY, contract_id TEXT NOT NULL REFERENCES clarion_project_supplier_contracts(id), sequence INTEGER NOT NULL CHECK(sequence>0),
 label TEXT NOT NULL, amount_ugx INTEGER NOT NULL CHECK(amount_ugx>0), due_date TEXT, milestone_id TEXT REFERENCES clarion_project_milestones(id),
 requires_inspection INTEGER NOT NULL CHECK(requires_inspection IN (0,1)), UNIQUE(contract_id,sequence)
);
CREATE TABLE clarion_project_supplier_installment_requests (
 installment_id TEXT PRIMARY KEY REFERENCES clarion_project_supplier_installments(id),
 request_id TEXT NOT NULL UNIQUE REFERENCES clarion_project_spending_requests(id)
);
CREATE TABLE clarion_project_supplier_cancel_votes (
 contract_id TEXT NOT NULL REFERENCES clarion_project_supplier_contracts(id), voter_id TEXT NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL, recorded_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(contract_id,voter_id)
);
