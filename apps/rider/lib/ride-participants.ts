/** Derive presentation only; no order stage, contact access, or payment logic changes. */
export function rideParticipantPresentation(order: {
  passenger_name?: string | null; passenger_phone?: string | null; customer_name?: string | null;
}) {
  const namedPassenger = order.passenger_name?.trim();
  const passengerPhone = order.passenger_phone?.trim() || null;
  const booker = order.customer_name?.trim() || "Booking account";
  const delegated = Boolean(namedPassenger || passengerPhone);
  const passenger = delegated ? namedPassenger || "Passenger" : order.customer_name?.trim() || "Passenger";
  return {
    delegated,
    passenger,
    booker,
    passengerPhone,
    contactFallback: delegated ? "Call booker" : "Call passenger",
    messageLabel: delegated ? "Message booker" : "Message passenger",
    paymentPending: delegated ? "Waiting for the booker’s payment" : "Waiting for the passenger’s payment",
    dropOffDescription: delegated
      ? "Confirm the passenger has reached the drop-off. The booker confirms completion in their app after checking with the passenger."
      : "Confirm the passenger has reached the drop-off. They confirm completion in their app.",
    confirmationPending: delegated ? "Waiting for booker confirmation" : "Waiting for passenger confirmation",
  };
}
