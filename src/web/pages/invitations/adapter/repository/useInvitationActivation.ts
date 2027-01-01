import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, send } from "../../../../api";
import type { InvitationInfo } from "../../domain/Invitation";

const isNotFoundError = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "status" in error &&
  error.status === 404;
export const useInvitationActivation = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    setError("");
    api<InvitationInfo>(`/invitations/${token}`)
      .then(setInfo)
      .catch((caught: unknown) => {
        setInfo(null);
        if (isNotFoundError(caught)) return;
        console.error(caught);
        setError("招待を読み込めませんでした");
      })
      .finally(() => setLoading(false));
  }, [token]);
  const accept = async (password: string) => {
    try {
      await api(`/invitations/${token}/accept`, send("POST", { password }));
      navigate("/requests");
    } catch {
      setError("アカウントを有効化できません");
    }
  };
  return { loading, info, error, accept };
};
