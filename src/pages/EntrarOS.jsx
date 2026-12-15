import { Link, Navigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import EntrarOSLayout, { LoginPrimaryButton } from "./EntrarOSLayout";

export default function EntrarOS() {
  const { isAuthenticated, isLoadingAuth, authChecked } = useAuth();
  if (isAuthenticated) return <Navigate to="/os" replace />;
  return (
    <EntrarOSLayout
      loading={isLoadingAuth || !authChecked}
      action={<LoginPrimaryButton onClick={() => base44.auth.redirectToLogin("/os")} />}
      backLink={(
        <Link to="/next-os" className="mx-auto mt-5 flex w-fit items-center gap-2 text-xs text-white/28 transition hover:text-white/65">
          <ArrowLeft className="h-3.5 w-3.5" />
          Conhecer o Next OS
        </Link>
      )}
    />
  );
}
