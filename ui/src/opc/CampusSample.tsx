import { useEffect, useState } from "react";
import { ArrowUpRight, Camera } from "lucide-react";
import { Action, Modal, Problem } from "./Forms";
import { errorText } from "./model";

export function CampusSample() {
  const [opened, setOpened] = useState(false),
    [html, setHtml] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    if (!opened || html) return;
    let current = true;
    Promise.all([
      import("../../../examples/campus-studio/index.html?raw"),
      import("../../../examples/campus-studio/studio.css?raw"),
      import("../../../examples/campus-studio/studio.js?raw"),
      import("../../../examples/campus-studio/graduation.jpg?inline"),
    ])
      .then(([page, style, script, photo]) => {
        const preview = page.default
          .replace(
            "script-src 'self'; style-src 'self'; img-src 'self'",
            "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:",
          )
          .replace(
            '<link rel="stylesheet" href="studio.css">',
            () => "<style>" + style.default + "</style>",
          )
          .replace('<script src="studio.js" defer></script>', "")
          .replace('src="graduation.jpg"', () => 'src="' + photo.default + '"')
          .replace(
            "</body>",
            () => "<script>" + script.default + "</script></body>",
          );
        if (current) setHtml(preview);
      })
      .catch((e) => {
        if (current) setError(errorText(e));
      });
    return () => {
      current = false;
    };
  }, [opened, html]);
  return (
    <section className="opc-panel opc-resource">
      <Camera />
      <div>
        <h3>校园摄影预约页</h3>
        <p>随演示项目提供的独立样本。可预览拍摄意向、修改和导出草稿。</p>
        <Action
          variant="outline"
          onClick={() => {
            setError("");
            setOpened(true);
          }}
        >
          预览独立样本 <ArrowUpRight size={15} />
        </Action>
      </div>
      {opened && (
        <Modal
          title="校园摄影预约页 · 独立样本"
          onClose={() => setOpened(false)}
        >
          <Problem text={error} />
          {html ? (
            <iframe
              title="校园摄影独立演示"
              className="opc-sample-frame"
              sandbox="allow-scripts allow-downloads"
              referrerPolicy="no-referrer"
              srcDoc={html}
            />
          ) : (
            !error && <p>正在加载样本…</p>
          )}
        </Modal>
      )}
    </section>
  );
}
