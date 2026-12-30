import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, send } from "../../../../api";
import type { InvitationInfo } from "../../domain/Invitation";
export const useInvitationActivation = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    api<InvitationInfo>(`/invitations/${token}`)
      .then(setInfo)
      .catch(() => setInfo(null))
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
