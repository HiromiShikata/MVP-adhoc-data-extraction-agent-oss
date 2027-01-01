import type {
  FilledLegalDocumentBlock,
  FilledLegalDocumentPart,
} from "../../domain/fillLegalDocumentBlanks";
import type { LegalDocumentViewState } from "../../domain/legalDocumentViewState";

const renderPart = (part: FilledLegalDocumentPart, key: string) =>
  part.kind === "text" ? (
    <span key={key}>{part.text}</span>
  ) : (
    <ul key={key} className="legal-list">
      {part.items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

const renderBlock = (block: FilledLegalDocumentBlock, key: string) => {
  if (block.kind === "table")
    return (
      <table key={key} className="legal-table">
        <tbody>
          {block.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  if (block.kind === "paragraph")
    return (
      <div key={key} className="legal-paragraph">
        {block.parts.map((part, index) => renderPart(part, `${key}-${index}`))}
      </div>
    );
  if (block.kind === "title")
    return (
      <h1 key={key} className="legal-title">
        {block.text}
      </h1>
    );
  return (
    <h2 key={key} className="legal-heading">
      {block.text}
    </h2>
  );
};

export const LegalDocumentView = ({
  state,
}: {
  state: LegalDocumentViewState;
}) => {
  if (state.kind === "loading")
    return <div className="center">読み込み中…</div>;
  if (state.kind === "unavailable")
    return (
      <div className="legal-page">
        <div className="legal-card">
          <p className="legal-unavailable">このページは公開されていません。</p>
        </div>
      </div>
    );
  return (
    <div className="legal-page">
      <article className="legal-card legal-document">
        {state.blocks.map((block, index) =>
          renderBlock(block, `block-${index}`),
        )}
      </article>
    </div>
  );
};
