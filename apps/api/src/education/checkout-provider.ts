import { z } from "zod";

export const packageName = "online.peebee.customer";
export type Intent = {
  id: string;
  publication: string;
  buyer: string;
  course: string;
  account: string;
  channel: string;
  product: string;
  payer: string;
  gross: number;
  token: string;
  acknowledged: number;
};

const playRoot =
  "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" +
  packageName +
  "/purchases/";
export async function play(path: string, post = false) {
  const bearer = process.env.LEARN_PLAY_TEST_ACCESS_TOKEN;
  if (!bearer) throw Error("Play sandbox unavailable");
  const res = await fetch(playRoot + path, {
    method: post ? "POST" : "GET",
    headers: { Authorization: "Bearer " + bearer },
  });
  if (!res.ok) throw Error("Play verification unavailable");
  return post ? {} : res.json();
}

export function playState(i: Intent, data: unknown) {
  const p = z
    .object({
      testPurchaseContext: z.object({}),
      obfuscatedExternalAccountId: z.literal(i.account),
      productLineItem: z.tuple([
        z.object({
          productId: z.literal(i.product),
          productOfferDetails: z
            .object({ quantity: z.literal(1).optional() })
            .optional(),
        }),
      ]),
      purchaseStateContext: z.object({
        purchaseState: z.enum(["PURCHASED", "PENDING", "CANCELLED"]),
      }),
      acknowledgementState: z.string().optional(),
    })
    .parse(data);
  return p.purchaseStateContext.purchaseState;
}

export async function momo(
  i: Intent,
  start = false,
): Promise<ReturnType<typeof momoState> | null> {
  const root = "https://sandbox.momodeveloper.mtn.com/collection/";
  const key = process.env.LEARN_MTN_TEST_KEY,
    basic = process.env.LEARN_MTN_TEST_BASIC;
  if (!key || !basic) throw Error("MTN sandbox unavailable");
  const headers = { "Ocp-Apim-Subscription-Key": key };
  const auth = await fetch(root + "token/", {
    method: "POST",
    headers: { ...headers, Authorization: "Basic " + basic },
  });
  if (!auth.ok) throw Error("MTN authentication failed");
  const { access_token } = z
    .object({ access_token: z.string() })
    .parse(await auth.json());
  const res = await fetch(
    root + "v1_0/requesttopay" + (start ? "" : "/" + i.id),
    {
      method: start ? "POST" : "GET",
      headers: {
        ...headers,
        "X-Target-Environment": "sandbox",
        Authorization: "Bearer " + access_token,
        ...(start
          ? { "X-Reference-Id": i.id, "Content-Type": "application/json" }
          : {}),
      },
      body: start
        ? JSON.stringify({
            amount: String(i.gross),
            currency: "EUR",
            externalId: i.id,
            payer: { partyIdType: "MSISDN", partyId: i.payer },
            payerMessage: "Course sandbox",
            payeeNote: "Course sandbox",
          })
        : undefined,
    },
  );
  if (start && [202, 409].includes(res.status)) return null;
  if (!start && res.status === 404) {
    // A lost initiation response can be retried with the original provider UUID.
    await momo(i, true);
    return null;
  }
  if (!res.ok || start) throw Error("MTN check unavailable");
  return momoState(i, await res.json());
}
export function momoState(i: Intent, data: unknown) {
  return z
    .object({
      externalId: z.literal(i.id),
      amount: z
        .union([z.string().regex(/^\d+(?:\.0+)?$/), z.number()])
        .transform(Number)
        .refine((n) => n === i.gross),
      currency: z.literal("EUR"),
      payer: z.object({
        partyIdType: z.literal("MSISDN"),
        partyId: z.literal(i.payer),
      }),
      status: z.enum(["SUCCESSFUL", "FAILED", "PENDING"]),
      financialTransactionId: z.string().min(1).optional(),
    })
    .parse(data);
}
