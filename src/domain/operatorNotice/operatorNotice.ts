export type OperatorNoticeCategory =
  | "serverError"
  | "scheduledJobFailure"
  | "paymentNotificationFailure"
  | "clientError";
export type OperatorNoticeDelivery = "immediate" | "dailyDigest";
export const deliveryForCategory = (
  category: OperatorNoticeCategory,
): OperatorNoticeDelivery =>
  category === "clientError" ? "dailyDigest" : "immediate";
