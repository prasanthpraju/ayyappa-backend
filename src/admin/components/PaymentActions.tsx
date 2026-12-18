
import React, { useState } from "react";
import {
  unstable_useContentManagerContext as useContentManagerContext,
  useFetchClient,
} from "@strapi/strapi/admin";

const PaymentActions = () => {
  const context = useContentManagerContext() as any;
  const { post } = useFetchClient();

  const [loading, setLoading] = useState(false);

  // Identify the current Content Manager model.
  const currentModel =
    context?.slug ||
    context?.model ||
    context?.contentType?.uid ||
    "";

  // Get the current Strapi document ID.
  const pathParts = window.location.pathname.split("/");
  const routeDocumentId = pathParts[pathParts.length - 1];

  const documentId =
    context?.form?.values?.documentId ||
    context?.initialValues?.documentId ||
    context?.modifiedData?.documentId ||
    context?.document?.documentId ||
    context?.id ||
    (routeDocumentId && routeDocumentId !== "create"
      ? decodeURIComponent(routeDocumentId)
      : "");

  const isPaymentModel =
    currentModel === "api::payment.payment" ||
    window.location.pathname.includes("api::payment.payment");

  if (!isPaymentModel || !documentId) {
    return null;
  }

  // VERIFY PAYMENT
  const verifyPayment = async () => {
    const confirmed = window.confirm(
      "Verify this payment and confirm all linked bookings?"
    );

    if (!confirmed) return;

    try {
      setLoading(true);

      const response = await post(
        `/api/payments/${encodeURIComponent(documentId)}/approve`,
        {
          adminRemarks: "",
        }
      );

      const data = response.data as {
        success?: boolean;
        emailSent?: boolean;
        message?: string;
      };

      if (data.success === false) {
        throw new Error(
          data.message || "Payment verification failed."
        );
      }

      if (data.emailSent === false) {
        window.alert(
          data.message ||
            "Payment verified, but confirmation emails could not be sent. Check Strapi logs."
        );
      } else {
        window.alert(
          "Payment verified successfully. PDF receipt and confirmation emails have been processed."
        );
      }

      window.location.reload();
    } catch (error: any) {
      console.error("Payment verification error:", error);

      window.alert(
        error?.response?.data?.error?.message ||
          error?.response?.data?.message ||
          error?.message ||
          "Payment verification failed."
      );
    } finally {
      setLoading(false);
    }
  };

  // REJECT PAYMENT
  const rejectPayment = async () => {
    const reason = window.prompt(
      "Enter the payment rejection reason:"
    );

    if (!reason?.trim()) return;

    const confirmed = window.confirm(
      "Are you sure you want to reject this payment?"
    );

    if (!confirmed) return;

    try {
      setLoading(true);

      const response = await post(
        `/api/payments/${encodeURIComponent(documentId)}/reject`,
        {
          adminRemarks: reason.trim(),
        }
      );

      const data = response.data as {
        success?: boolean;
        emailSent?: boolean;
        message?: string;
      };

      if (data.success === false) {
        throw new Error(
          data.message || "Payment rejection failed."
        );
      }

      if (data.emailSent === false) {
        window.alert(
          data.message ||
            "Payment rejected, but notification emails could not be sent. Check Strapi logs."
        );
      } else {
        window.alert(
          "Payment rejected successfully. Notification emails have been processed."
        );
      }

      window.location.reload();
    } catch (error: any) {
      console.error("Payment rejection error:", error);

      window.alert(
        error?.response?.data?.error?.message ||
          error?.response?.data?.message ||
          error?.message ||
          "Payment rejection failed."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        marginRight: 12,
        alignItems: "center",
      }}
    >
      <button
        type="button"
        disabled={loading}
        onClick={verifyPayment}
        style={{
          background: "#328048",
          color: "#ffffff",
          border: 0,
          borderRadius: 5,
          padding: "9px 14px",
          cursor: loading ? "not-allowed" : "pointer",
          opacity: loading ? 0.6 : 1,
          fontWeight: 600,
        }}
      >
        {loading ? "Processing..." : "Verify Payment"}
      </button>

      <button
        type="button"
        disabled={loading}
        onClick={rejectPayment}
        style={{
          background: "#d02b20",
          color: "#ffffff",
          border: 0,
          borderRadius: 5,
          padding: "9px 14px",
          cursor: loading ? "not-allowed" : "pointer",
          opacity: loading ? 0.6 : 1,
          fontWeight: 600,
        }}
      >
        Reject Payment
      </button>
    </div>
  );
};

export default PaymentActions;
