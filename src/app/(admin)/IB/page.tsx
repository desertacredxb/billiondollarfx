"use client";

import { authenticatedFetch } from "../../../../lib/apiClient";
import { loadIBRequests, type IBApplication as IBRequest } from "../../../../lib/ibRequests";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AdminIbFunding from "../../../../components/AdminIbFunding";
import { useAdminSession } from "../../../../lib/adminSession";
import Button from "../../../../components/Button";


export default function IBRequestsPage() {
  const router = useRouter();
  const session = useAdminSession();
  const partnerAccess = session?.role === "owner" || session?.permissions.includes("partners");
  const fullFundingAccess = session?.role === "owner" || (partnerAccess && session?.permissions.includes("clients") && session.permissions.includes("finance"));
  const directoryAccess = session?.permissions.includes("ib_funding_view");
  const [requests, setRequests] = useState<IBRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [isApprove, setIsApprove] = useState(false);
  const [isReject, setIsReject] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<IBRequest | null>(
    null
  );
  const [searchTerm, setSearchTerm] = useState(""); // 🔹 new state

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10; // number of records per page

  const filteredRequests = requests.filter((ib) =>
    ib.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const currentTotal = filteredRequests.length;
  const totalPages = Math.ceil(currentTotal / pageSize);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const currentData = filteredRequests.slice(startIndex, endIndex);

  const handleNext = () => setCurrentPage((p) => Math.min(p + 1, totalPages));
  const handlePrev = () => setCurrentPage((p) => Math.max(p - 1, 1));
  const handleFirst = () => setCurrentPage(1);
  const handleLast = () => setCurrentPage(totalPages);
  const jumpTo = (page: number) => setCurrentPage(page);

  // Dynamic pagination buttons like: 1 ... 4 5 6 ... 10
  const pageButtons = (() => {
    const pages: (number | string)[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      if (currentPage > 3) pages.push(1, "...");
      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (currentPage < totalPages - 2) pages.push("...", totalPages);
    }
    return pages;
  })();

  const fetchRequests = async () => {
    try {
      setLoading(true);
      setLoadError("");
      setRequests(await loadIBRequests());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load IB requests. Please retry.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("adminToken");
    if (!token) {
      router.push("/admin-login");
      return;
    }
    fetchRequests();
  }, []);

  const approve = async (email: string) => {
    setIsApprove(true);
    try {
      const res = await authenticatedFetch(
        `${process.env.NEXT_PUBLIC_API_BASE}/api/ib/${encodeURIComponent(email)}/approve`,
        { method: "PUT" }
      );
      const data = await res.json();
      alert(data.message);
      fetchRequests();
    } catch (err) {
      console.error("Approve error:", err);
    } finally {
      setIsApprove(false);
    }
  };

  const reject = async (email: string) => {
    const reason = window.prompt("Give the client a clear rejection reason (10–1000 characters):");
    if (reason === null) return;
    if (reason.trim().length < 10 || reason.trim().length > 1000) { alert("Please enter a clear reason between 10 and 1000 characters."); return; }
    setIsReject(true);
    try {
      const res = await authenticatedFetch(
        `${process.env.NEXT_PUBLIC_API_BASE}/api/ib/${email}/reject`,
        { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: reason.trim() }) }
      );
      const data = await res.json();
      alert(data.message);
      fetchRequests();
    } catch (err) {
      console.error("Reject error:", err);
    } finally {
      setIsReject(false);
    }
  };

  return (
    <div className="min-h-screen text-white p-6">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">IB Requests</h1>
        <p className="text-gray-400 mt-1 text-sm">
          List of Introducing Broker requests
        </p>
        <hr className="mt-4 border-gray-700" />
      </div>

      {/* 🔹 Search bar */}
      <div className="mb-6">
        <input
          type="text"
          placeholder="Search by email..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full md:w-1/3 px-4 py-2 rounded-lg bg-[#111827] border border-gray-600 text-sm text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      {loadError && <div role="alert" className="mb-4 rounded-lg border border-red-700 p-4"><p className="mb-3">{loadError}</p><Button text={loading ? "Loading..." : "Retry"} disabled={loading} onClick={fetchRequests} /></div>}
      {loading ? (
        <p className="text-gray-400">Loading requests...</p>
      ) : loadError ? null : currentData.length === 0 ? (
        <p className="text-gray-400 text-center py-10">No IB requests found.</p>
      ) : (
        <div className="rounded-lg border border-[#1f2937] overflow-hidden">
          {/* Desktop Table */}
          <table className="hidden md:table w-full text-sm text-left">
            <thead className="bg-[#1f2937] text-gray-300 uppercase text-xs">
              <tr>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Commission</th>
                <th className="px-4 py-3">Existing Clients</th>
                <th className="px-4 py-3">Offer Education</th>
                <th className="px-4 py-3">Expected Clients</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Referral Code</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {currentData.map((ib) => (
                <tr
                  key={ib._id}
                  className="border-b border-gray-700 hover:bg-[#111827]"
                >
                  <td className="px-4 py-3">{ib.email}</td>
                  <td className="px-4 py-3">
                    {ib.commission?.toFixed(2) ?? "—"}
                  </td>
                  <td className="px-4 py-3">{ib.existingClientBase}</td>
                  <td className="px-4 py-3">{ib.offerEducation}</td>
                  <td className="px-4 py-3">{ib.expectedClientsNext3Months}</td>
                  <td
                    className={`px-4 py-3 font-semibold ${
                      ib.status === "approved"
                        ? "text-green-400"
                        : ib.status === "rejected"
                        ? "text-red-400"
                        : "text-yellow-400"
                    }`}
                  >
                    {ib.status}
                  </td>
                  <td className="px-4 py-3">{ib.referralCode || "—"}</td>
                  <td className="px-4 py-3">
                    <Button
                      onClick={() => setSelectedRequest(ib)}
                      text="View"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Mobile List */}
          <div className="md:hidden space-y-4">
            {filteredRequests.map((ib) => (
              <div
                key={ib._id}
                className="p-4 border border-gray-700 rounded-lg bg-[#111827]"
              >
                <p className="text-sm">
                  <b>Email:</b> {ib.email}
                </p>
                <p className="text-sm">
                  <b>Commission:</b> {ib.commission?.toFixed(2) ?? "—"}
                </p>
                <p className="text-sm">
                  <b>Status:</b>{" "}
                  <span
                    className={`font-semibold ${
                      ib.status === "approved"
                        ? "text-green-400"
                        : ib.status === "rejected"
                        ? "text-red-400"
                        : "text-yellow-400"
                    }`}
                  >
                    {ib.status}
                  </span>
                </p>
                <div className="mt-5">
                  <Button
                    onClick={() => setSelectedRequest(ib)}
                    text="View"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pagination Section */}
      {totalPages > 1 && (
        <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="text-sm text-gray-400">
            {currentTotal > 0 ? (
              <>
                Showing{" "}
                <span className="text-white">
                  {startIndex + 1}-{Math.min(endIndex, currentTotal)}
                </span>{" "}
                of <span className="text-white">{currentTotal}</span>
              </>
            ) : (
              "No records"
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleFirst}
              disabled={currentPage === 1}
              className="px-3 py-1 rounded bg-gray-700 text-white hover:bg-gray-600 disabled:opacity-50"
            >
              « First
            </button>
            <button
              onClick={handlePrev}
              disabled={currentPage === 1}
              className="px-3 py-1 rounded bg-gray-700 text-white hover:bg-gray-600 disabled:opacity-50"
            >
              ‹ Prev
            </button>

            {pageButtons.map((btn, i) =>
              typeof btn === "number" ? (
                <button
                  key={i}
                  onClick={() => jumpTo(btn)}
                  className={`px-3 py-1 rounded ${
                    btn === currentPage
                      ? "bg-[var(--primary)] text-white"
                      : "bg-gray-700 text-gray-300 hover:bg-gray-600"
                  }`}
                >
                  {btn}
                </button>
              ) : (
                <span key={i} className="px-2 select-none text-gray-400">
                  {btn}
                </span>
              )
            )}

            <button
              onClick={handleNext}
              disabled={currentPage === totalPages}
              className="px-3 py-1 rounded bg-gray-700 text-white hover:bg-gray-600 disabled:opacity-50"
            >
              Next ›
            </button>
            <button
              onClick={handleLast}
              disabled={currentPage === totalPages}
              className="px-3 py-1 rounded bg-gray-700 text-white hover:bg-gray-600 disabled:opacity-50"
            >
              Last »
            </button>
          </div>
        </div>
      )}

      {/* ✅ Details Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
          <div className="bg-[#1f2937] rounded-lg p-6 w-11/12 md:w-3/4 max-h-[90vh] overflow-y-auto space-y-3 relative">
            <button
              onClick={() => setSelectedRequest(null)}
              className="absolute top-3 right-3 text-gray-400 hover:text-white"
            >
              ✕
            </button>

            <h2 className="text-2xl font-bold mb-4">{selectedRequest.email}</h2>

            <p>
              <b>Referral Code:</b> {selectedRequest.referralCode || "—"}
            </p>
            <p>
              <b>Commission:</b> {selectedRequest.commission?.toFixed(2) || "—"}
            </p>

            <hr className="my-6 border-gray-700" />
            {fullFundingAccess || (directoryAccess && selectedRequest.status === "approved") ? (
              <AdminIbFunding key={selectedRequest._id} ibId={selectedRequest._id} scope={fullFundingAccess ? "admin" : "directory"} />
            ) : null}

            {selectedRequest.status !== "approved" && <p className="mt-4 rounded-lg border border-gray-700 p-3 text-gray-300"><strong>Application reason:</strong> {selectedRequest.statusReason || (selectedRequest.status === "rejected" ? "This earlier application was rejected. The client can apply again to request a fresh eligibility check." : "Awaiting identity verification or application review.")}</p>}
            <div className="flex justify-end gap-3 mt-6">
              {selectedRequest.status !== "approved" && (selectedRequest.canApprove ?? session?.role === "owner") && (
                <Button
                  onClick={async () => {
                    await approve(selectedRequest.email);
                    setSelectedRequest(null);
                  }}
                  disabled={isApprove || isReject}
                  text={isApprove ? "Approving..." : selectedRequest.approvalProvider === "veriff" ? "Approve using verified KYC" : "Approve"}
                />
              )}
              {partnerAccess && selectedRequest.status !== "rejected" && selectedRequest.approvalProvider !== "veriff" && (
                <Button
                  onClick={async () => {
                    await reject(selectedRequest.email);
                    setSelectedRequest(null);
                  }}
                  text={isReject ? "Rejecting..." : "Reject"}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
