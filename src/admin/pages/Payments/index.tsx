import React, { useCallback, useEffect, useState } from "react";
import { useFetchClient } from "@strapi/strapi/admin";

type Booking = {
  documentId: string;
  bookingNumber?: string;
  bookingDate?: string;
  bookingStatus?: string;
  totalAmount?: number;
  devoteeName?: string;
};

type Payment = {
  documentId: string;
  paymentNumber: string;
  amount: number;
  transactionId?: string;
  paymentStatus: "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED";
  customerId?: number;
  customerEmail?: string;
  paymentScreenshot?: {
    url?: string;
    formats?: Record<string, { url?: string }>;
  };
  bookings?: Booking[];
  adminRemarks?: string;
  createdAt?: string;
};

const API_URL = "/payments";

const styles: Record<string, React.CSSProperties> = {
  page: { padding: 28, color: "#32324d" },
  heading: { fontSize: 24, fontWeight: 700, marginBottom: 6 },
  subtitle: { color: "#666687", marginBottom: 24 },
  stats: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))",
    gap: 14,
    marginBottom: 24,
  },
  stat: {
    background: "#fff",
    border: "1px solid #eaeaef",
    borderRadius: 8,
    padding: 18,
  },
  statLabel: { color: "#666687", fontSize: 13 },
  statValue: { fontSize: 25, fontWeight: 700, marginTop: 8 },
  toolbar: {
    display: "flex",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 16,
  },
  input: {
    padding: "10px 12px",
    border: "1px solid #dcdce4",
    borderRadius: 5,
    minWidth: 220,
    fontSize: 14,
  },
  tableWrapper: {
    overflowX: "auto",
    background: "#fff",
    border: "1px solid #eaeaef",
    borderRadius: 8,
  },
  table: { width: "100%", borderCollapse: "collapse", minWidth: 1050 },
  th: {
    textAlign: "left",
    padding: 14,
    background: "#f6f6f9",
    color: "#666687",
    fontSize: 12,
    borderBottom: "1px solid #eaeaef",
  },
  td: {
    padding: 14,
    borderBottom: "1px solid #eaeaef",
    fontSize: 13,
    verticalAlign: "top",
  },
  button: {
    border: 0,
    borderRadius: 5,
    padding: "9px 13px",
    cursor: "pointer",
    fontWeight: 600,
    marginRight: 6,
    marginBottom: 5,
  },
  primary: { background: "#328048", color: "#fff" },
  danger: { background: "#d02b20", color: "#fff" },
  secondary: { background: "#eaeaef", color: "#32324d" },
  error: {
    padding: 14,
    background: "#fcecea",
    color: "#b42318",
    borderRadius: 6,
    marginBottom: 16,
  },
  modal: {
    background: "#fff",
    border: "1px solid #eaeaef",
    borderRadius: 8,
    padding: 20,
    marginBottom: 18,
  },
  textarea: {
    width: "100%",
    minHeight: 90,
    padding: 12,
    border: "1px solid #dcdce4",
    borderRadius: 5,
    marginTop: 10,
    marginBottom: 12,
    boxSizing: "border-box",
  },
};

const formatDate = (value?: string) =>
  value ? new Date(value).toLocaleString("en-IN") : "—";

const formatAmount = (value?: number) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
  })}`;

const PaymentsPage = () => {
  const { get, post } = useFetchClient();

  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [processing, setProcessing] = useState("");
  const [rejectingPayment, setRejectingPayment] = useState<Payment | null>(
    null,
  );
  const [rejectionReason, setRejectionReason] = useState("");

  const loadPayments = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const response = await get(API_URL);
      const data = response.data as { payments?: Payment[] };
      setPayments(data?.payments || []);
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.message ||
          "Unable to load payments.",
      );
    } finally {
      setLoading(false);
    }
  }, [get]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const approvePayment = async (payment: Payment) => {
    if (
      !window.confirm(
        `Verify ${payment.paymentNumber}? Linked pending bookings will be confirmed.`,
      )
    ) {
      return;
    }

    try {
      setProcessing(payment.documentId);
      setError("");

      await post(`${API_URL}/${payment.documentId}/approve`, {
        adminRemarks: "",
      });

      await loadPayments();
      window.alert("Payment verified successfully.");
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          "Unable to verify payment.",
      );
    } finally {
      setProcessing("");
    }
  };

  const rejectPayment = async () => {
    if (!rejectingPayment) return;

    if (!rejectionReason.trim()) {
      setError("Please enter a rejection reason.");
      return;
    }

    try {
      setProcessing(rejectingPayment.documentId);
      setError("");

      await post(`${API_URL}/${rejectingPayment.documentId}/reject`, {
        adminRemarks: rejectionReason.trim(),
      });

      setRejectingPayment(null);
      setRejectionReason("");
      await loadPayments();

      window.alert("Payment rejected successfully.");
    } catch (err: any) {
      setError(
        err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          "Unable to reject payment.",
      );
    } finally {
      setProcessing("");
    }
  };

  const filteredPayments = payments.filter((payment) => {
    const matchesStatus = filter === "ALL" || payment.paymentStatus === filter;

    const searchText = search.toLowerCase();

    const values = [
      payment.paymentNumber,
      payment.transactionId,
      payment.customerEmail,
      String(payment.customerId || ""),
      ...(payment.bookings || []).map((b) => b.bookingNumber || ""),
    ];

    const matchesSearch = values.some((value) =>
      String(value || "")
        .toLowerCase()
        .includes(searchText),
    );

    return matchesStatus && matchesSearch;
  });

  const pendingCount = payments.filter(
    (p) => p.paymentStatus === "PENDING_VERIFICATION",
  ).length;

  const verifiedCount = payments.filter(
    (p) => p.paymentStatus === "VERIFIED",
  ).length;

  const rejectedCount = payments.filter(
    (p) => p.paymentStatus === "REJECTED",
  ).length;

  return (
    <div style={styles.page}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <h1 style={styles.heading}>Payment Management</h1>
          <p style={styles.subtitle}>
            Review payment proofs and verify or reject customer payments.
          </p>
        </div>

        <button
          style={{ ...styles.button, ...styles.secondary }}
          onClick={loadPayments}
          disabled={loading}
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {error && <div style={styles.error}>{error}</div>}

      <div style={styles.stats}>
        {[
          ["Total Payments", payments.length],
          ["Pending Verification", pendingCount],
          ["Verified", verifiedCount],
          ["Rejected", rejectedCount],
        ].map(([label, value]) => (
          <div style={styles.stat} key={String(label)}>
            <div style={styles.statLabel}>{label}</div>
            <div style={styles.statValue}>{value}</div>
          </div>
        ))}
      </div>

      {rejectingPayment && (
        <div style={styles.modal}>
          <h3 style={{ marginTop: 0 }}>Reject Payment</h3>

          <p>
            Payment: <strong>{rejectingPayment.paymentNumber}</strong>
          </p>

          <label htmlFor="rejection-reason">Rejection reason (required)</label>

          <textarea
            id="rejection-reason"
            style={styles.textarea}
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            placeholder="Explain why this payment proof is rejected..."
          />

          <button
            style={{ ...styles.button, ...styles.danger }}
            onClick={rejectPayment}
            disabled={!!processing}
          >
            Confirm Rejection
          </button>

          <button
            style={{ ...styles.button, ...styles.secondary }}
            onClick={() => {
              setRejectingPayment(null);
              setRejectionReason("");
            }}
          >
            Cancel
          </button>
        </div>
      )}

      <div style={styles.toolbar}>
        <input
          style={styles.input}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search payment, UTR, email, booking..."
        />

        <select
          style={styles.input}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="ALL">All Payments</option>
          <option value="PENDING_VERIFICATION">Pending</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {loading ? (
        <p>Loading payments...</p>
      ) : (
        <div style={styles.tableWrapper}>
          <table style={styles.table}>
            <thead>
              <tr>
                {[
                  "Payment",
                  "Customer",
                  "Bookings",
                  "Amount",
                  "UTR / Transaction ID",
                  "Payment Proof",
                  "Status",
                  "Submitted",
                  "Actions",
                ].map((heading) => (
                  <th style={styles.th} key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredPayments.map((payment) => {
                const screenshotUrl =
                  payment.paymentScreenshot?.formats?.large?.url ||
                  payment.paymentScreenshot?.url;

                return (
                  <tr key={payment.documentId}>
                    <td style={styles.td}>
                      <strong>{payment.paymentNumber}</strong>
                    </td>

                    <td style={styles.td}>
                      {payment.customerEmail || "—"}
                      <br />
                      <small>Customer ID: {payment.customerId || "—"}</small>
                    </td>

                    <td style={styles.td}>
                      {(payment.bookings || []).map((booking) => (
                        <div
                          key={booking.documentId}
                          style={{ marginBottom: 6 }}
                        >
                          <strong>{booking.bookingNumber || "Booking"}</strong>
                          <br />
                          {booking.bookingDate || "—"}
                          <br />
                          <small>{booking.devoteeName || ""}</small>
                        </div>
                      ))}
                    </td>

                    <td style={styles.td}>
                      <strong>{formatAmount(payment.amount)}</strong>
                    </td>

                    <td style={styles.td}>
                      {payment.transactionId || "Not provided"}
                    </td>

                    <td style={styles.td}>
                      {screenshotUrl ? (
                        <a
                          href={
                            screenshotUrl.startsWith("http")
                              ? screenshotUrl
                              : `${window.location.origin}${screenshotUrl}`
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          View Screenshot
                        </a>
                      ) : (
                        "No screenshot"
                      )}
                    </td>

                    <td style={styles.td}>
                      <span
                        style={{
                          color:
                            payment.paymentStatus === "VERIFIED"
                              ? "#328048"
                              : payment.paymentStatus === "REJECTED"
                                ? "#d02b20"
                                : "#b58105",
                          fontWeight: 700,
                        }}
                      >
                        {payment.paymentStatus.replaceAll("_", " ")}
                      </span>

                      {payment.adminRemarks && (
                        <div style={{ marginTop: 6, color: "#666687" }}>
                          <small>{payment.adminRemarks}</small>
                        </div>
                      )}
                    </td>

                    <td style={styles.td}>{formatDate(payment.createdAt)}</td>

                    <td style={styles.td}>
                      {payment.paymentStatus === "PENDING_VERIFICATION" ? (
                        <>
                          <button
                            style={{ ...styles.button, ...styles.primary }}
                            disabled={!!processing}
                            onClick={() => approvePayment(payment)}
                          >
                            {processing === payment.documentId
                              ? "Processing..."
                              : "Verify"}
                          </button>

                          <button
                            style={{ ...styles.button, ...styles.danger }}
                            disabled={!!processing}
                            onClick={() => {
                              setRejectingPayment(payment);
                              setRejectionReason("");
                              setError("");
                            }}
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredPayments.length === 0 && (
                <tr>
                  <td style={styles.td} colSpan={9}>
                    No payments found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default PaymentsPage;
