import Link from "next/link";

export default function MetaLeadNotice({ className = "" }: { className?: string }) {
  return <p className={`text-xs leading-5 text-slate-300 ${className}`}>
    By submitting, you agree to our <Link href="/Privacy-Policy" className="underline">Privacy Policy</Link>, including the use of cookies and similar technologies to measure our advertising.
  </p>;
}
