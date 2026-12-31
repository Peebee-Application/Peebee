export type ClearanceMode =
  | "list"
  | "buy"
  | "eat"
  | "ride"
  | "spaces"
  | "learn"
  | "care_prescription"
  | "care_lab_test"
  | "care_appointment";

export const CLEARANCE_MODE_LABELS: Record<ClearanceMode, string> = {
  list: "Peebee List (Shop & Deliver)",
  buy: "Peebee Buy",
  eat: "Peebee Eat",
  ride: "Peebee Ride",
  spaces: "Peebee Spaces",
  learn: "Peebee Learn",
  care_prescription: "Care — Prescription",
  care_lab_test: "Care — Lab Test",
  care_appointment: "Care — Appointment",
};

export interface ClearanceRequestItem {
  name: string;
  quantity: number;
  unit_price_ugx: number;
  line_total_ugx: number;
}

export interface ClearanceRequest {
  id: string;
  requester_user_id: string;
  requester_name: string | null;
  payer_user_id: string;
  payer_name: string | null;
  mode: ClearanceMode;
  title: string;
  note: string | null;
  amount_ugx: number;
  currency: string;
  list_id: string | null;
  order_id: string | null;
  entity_type: string | null;
  entity_id: string | null;
  merchant_or_facility_name: string | null;
  delivery_address: string | null;
  items: ClearanceRequestItem[];
  is_medical_private: boolean;
  status: "pending" | "paid" | "declined" | "cancelled" | "expired";
  paid_source: string | null;
  receipt_ref: string | null;
  decline_reason: string | null;
  expires_at: string;
  paid_at: string | null;
  created_at: string;
}

type RequestFn = <T>(path: string, init?: RequestInit) => Promise<T>;
const enc = (s: string) => encodeURIComponent(s);

export function clearanceRequestMethods(request: RequestFn) {
  const post = <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined });

  return {
    listClearanceRequests() {
      return request<{
        enabled: boolean;
        available?: boolean;
        allowed_modes: string[];
        limits?: { expiry_hours: number; max_amount_ugx: number };
        incoming: ClearanceRequest[];
        outgoing: ClearanceRequest[];
      }>("/v1/clearance-requests");
    },
    getClearanceRequest(id: string) {
      return request<{
        request: ClearanceRequest;
        viewer_role: "payer" | "requester";
      }>(`/v1/clearance-requests/${enc(id)}`);
    },
    createClearanceRequest(input: {
      payer_identifier: string;
      mode: ClearanceMode;
      title: string;
      note?: string;
      amount_ugx: number;
      list_id?: string;
      order_id?: string;
      entity_type?: string;
      entity_id?: string;
      merchant_or_facility_name?: string;
      delivery_address?: string;
      items?: Array<{ name: string; quantity?: number; unit_price_ugx?: number; line_total_ugx?: number }>;
      is_medical_private?: boolean;
    }) {
      return post<{
        id: string;
        status: string;
        payer_user_id: string;
        payer_name: string;
        mode: ClearanceMode;
        amount_ugx: number;
        expires_at: string;
        items_count: number;
      }>("/v1/clearance-requests", input);
    },
    payClearanceRequest(
      id: string,
      input: {
        payment_source: "wallet" | "purpose_account" | "family_care_account" | "mtn_momo" | "airtel_money" | "sandbox";
        purpose_account_id?: string;
        purpose_category?: string;
        family_care_account_id?: string;
        phone_number?: string;
      },
    ) {
      return post<{
        ok?: boolean;
        pending?: boolean;
        id?: string;
        status?: string;
        receipt_ref?: string;
        order_id?: string | null;
        order_dispatched?: boolean;
        message?: string;
      }>(`/v1/clearance-requests/${enc(id)}/pay`, input);
    },
    declineClearanceRequest(id: string, reason?: string) {
      return post<{ ok: boolean; id: string; status: string }>(`/v1/clearance-requests/${enc(id)}/decline`, { reason });
    },
    cancelClearanceRequest(id: string) {
      return post<{ ok: boolean; id: string; status: string }>(`/v1/clearance-requests/${enc(id)}/cancel`, {});
    },
  };
}
