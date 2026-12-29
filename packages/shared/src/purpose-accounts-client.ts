export type PurposeAccountCategory =
  | "groceries_household"
  | "school_education"
  | "health_care"
  | "food_dining"
  | "transport"
  | "utilities_airtime"
  | "shopping_general"
  | "beauty_personal_care"
  | "entertainment_gaming";

export const PURPOSE_CATEGORY_LABELS: Record<PurposeAccountCategory, string> = {
  groceries_household: "Groceries & Household",
  school_education: "School & Stationery",
  health_care: "Health & Care (Private)",
  food_dining: "Food & Dining",
  transport: "Transport & Rides",
  utilities_airtime: "Utilities & Airtime",
  shopping_general: "General Shopping",
  beauty_personal_care: "Salon & Personal Care",
  entertainment_gaming: "Entertainment & Gaming",
};

export interface PurposeAccountMember {
  user_id: string;
  name: string;
  role: "funder" | "manager" | "spender";
  can_fund: boolean;
  can_spend: boolean;
  can_monitor: boolean;
  created_at: string;
}

export interface PurposeAccountReceiptItem {
  id: string;
  item_name: string;
  item_category: string | null;
  quantity: number;
  unit_price_ugx: number;
  line_total_ugx: number;
}

export interface PurposeAccountTransaction {
  id: string;
  actor_user_id: string;
  actor_name: string;
  tx_type: "fund" | "spend" | "refund" | "care_release_in" | "return_to_funder";
  amount_ugx: number;
  category: PurposeAccountCategory | null;
  merchant_name: string | null;
  order_id: string | null;
  receipt_ref: string | null;
  is_medical_private: boolean;
  note: string | null;
  created_at: string;
  items: PurposeAccountReceiptItem[];
}

export interface PurposeAccount {
  id: string;
  owner_user_id: string;
  owner_name: string;
  name: string;
  purpose_note: string | null;
  restriction_mode: "category_locked" | "monitor_only";
  allowed_categories: PurposeAccountCategory[];
  balance_ugx: number;
  monthly_limit_ugx: number;
  month_spent_ugx: number;
  month_remaining_ugx: number;
  status: "active" | "frozen" | "closed";
  source_family_account_id: string | null;
  created_at: string;
  my_role: "owner" | "manager" | "funder" | "spender";
  can_fund: boolean;
  can_spend: boolean;
  can_monitor: boolean;
  can_manage: boolean;
  members: PurposeAccountMember[];
  transactions: PurposeAccountTransaction[];
}

type RequestFn = <T>(path: string, init?: RequestInit) => Promise<T>;
const enc = (s: string) => encodeURIComponent(s);

export function purposeAccountMethods(request: RequestFn) {
  const post = <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined });
  const patch = <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(body) });

  return {
    listPurposeAccounts() {
      return request<{
        enabled: boolean;
        available?: boolean;
        accounts: PurposeAccount[];
        categories: PurposeAccountCategory[];
        limits?: { max_per_user: number; default_monthly_limit_ugx: number; max_monthly_limit_ugx: number };
      }>("/v1/wallet/purpose-accounts");
    },
    createPurposeAccount(input: {
      name: string;
      purpose_note?: string;
      restriction_mode: "category_locked" | "monitor_only";
      allowed_categories: PurposeAccountCategory[];
      monthly_limit_ugx?: number;
      spender_identifier?: string;
    }) {
      return post<{
        id: string;
        name: string;
        restriction_mode: string;
        allowed_categories: PurposeAccountCategory[];
        monthly_limit_ugx: number;
        spender_added: boolean;
      }>("/v1/wallet/purpose-accounts", input);
    },
    updatePurposeAccount(
      id: string,
      input: {
        name?: string;
        purpose_note?: string | null;
        restriction_mode?: "category_locked" | "monitor_only";
        allowed_categories?: PurposeAccountCategory[];
        monthly_limit_ugx?: number;
        status?: "active" | "frozen";
      },
    ) {
      return patch<{ ok: boolean; id: string }>(`/v1/wallet/purpose-accounts/${enc(id)}`, input);
    },
    addPurposeAccountMember(id: string, input: { identifier: string; role: "spender" | "funder" | "manager" }) {
      return post<{ ok: boolean; member: { user_id: string; name: string; role: string } }>(
        `/v1/wallet/purpose-accounts/${enc(id)}/members`,
        input,
      );
    },
    removePurposeAccountMember(id: string, memberId: string) {
      return request<{ ok: boolean }>(`/v1/wallet/purpose-accounts/${enc(id)}/members/${enc(memberId)}`, { method: "DELETE" });
    },
    fundPurposeAccount(
      id: string,
      input: { amount_ugx: number; funding_source: "wallet" | "mtn_momo" | "airtel_money" | "sandbox"; phone_number?: string; note?: string },
    ) {
      return post<{ ok?: boolean; pending?: boolean; receipt_ref?: string; payment_ref?: string; balance_ugx?: number; message?: string }>(
        `/v1/wallet/purpose-accounts/${enc(id)}/fund`,
        input,
      );
    },
    spendPurposeAccount(
      id: string,
      input: {
        amount_ugx: number;
        category: PurposeAccountCategory;
        merchant_name: string;
        order_id?: string;
        note?: string;
        items?: Array<{ item_name: string; item_category?: PurposeAccountCategory; quantity: number; unit_price_ugx: number; line_total_ugx: number }>;
      },
    ) {
      return post<{
        ok: boolean;
        transaction_id: string;
        receipt_ref: string;
        balance_ugx: number;
        month_spent_ugx: number;
        is_medical_private: boolean;
        items_recorded: number;
      }>(`/v1/wallet/purpose-accounts/${enc(id)}/spend`, input);
    },
    returnPurposeAccountFunds(id: string, input: { amount_ugx: number; note?: string }) {
      return post<{ ok: boolean; receipt_ref: string; balance_ugx: number }>(
        `/v1/wallet/purpose-accounts/${enc(id)}/return-to-funder`,
        input,
      );
    },
  };
}
