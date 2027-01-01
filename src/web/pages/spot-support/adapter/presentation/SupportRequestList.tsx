import type { SpotRequest } from "../../../../types";

type SupportRequestListProps = {
  requests: SpotRequest[];
  onSelect: (request: SpotRequest) => void;
};

export const SupportRequestList = ({
  requests,
  onSelect,
}: SupportRequestListProps) => (
  <>
    {requests.map((request) => (
      <button
        type="button"
        className="support-item"
        key={request.id}
        onClick={() => onSelect(request)}
      >
        <span className="support-item-text">
          {request.questionText ?? request.text ?? request.id}
        </span>
        <span className="support-item-reason">{request.reason}</span>
        {request.createdAt && (
          <time className="support-item-time" dateTime={request.createdAt}>
            {new Intl.DateTimeFormat("ja-JP", {
              timeZone: "Asia/Tokyo",
              dateStyle: "medium",
              timeStyle: "short",
            }).format(new Date(request.createdAt))}
          </time>
        )}
      </button>
    ))}
  </>
);
