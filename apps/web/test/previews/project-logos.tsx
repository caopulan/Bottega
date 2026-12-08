import type { ProjectIconColor } from "@renaissancemind/contracts";
import {
  ChevronDownIcon,
  CornerUpLeftIcon,
  LayoutGridIcon,
  MessagesSquareIcon,
} from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { ProjectMonogram } from "../../src/components/ProjectMonogram";
import { SidebarScrolledProjects } from "../../src/components/sidebar/SidebarScrolledProjects";
import "./project-logos.css";

const groups = ["全部", "产品", "设计", "基础设施"];
const colors = [
  "blue",
  "amber",
  "violet",
  "emerald",
  "rose",
  "orange",
  "teal",
  "sky",
  "indigo",
] as const satisfies readonly ProjectIconColor[];
const sessions = [
  ["整理本周反馈", "设置页的交互细节", "发布前检查"],
  ["图标间距", "暗色主题", "组件样式"],
  ["服务配置", "构建记录", "更新依赖"],
];
const projects =
  "Atlas Beacon Canvas Drift Echo Forge Grove Harbor Iris Jasper Kite Lumen Mosaic Nova Orbit Prism Quill Relay Slate Tide Umbra Vale Wave Zenith"
    .split(" ")
    .map((name, index) => ({
      rowId: `folder:${name}`,
      displayName: name,
      group: groups[1 + (index % 3)]!,
      icon: <ProjectMonogram text={name[0]!} color={colors[index % colors.length]!} />,
      sessions: sessions[index % sessions.length]!,
    }));

export function ProjectLogosPreview() {
  const [group, setGroup] = useState("全部");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const content = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const shown = group === "全部" ? projects : projects.filter((project) => project.group === group);
  return (
    <section className="preview-panel" aria-label="侧栏预览">
      <header>
        <h1>
          <MessagesSquareIcon size={16} />
          会话
        </h1>
        <button
          type="button"
          className="reset"
          onClick={() =>
            viewport.current?.scrollTo({
              top: 0,
              behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                ? "instant"
                : "smooth",
            })
          }
        >
          <CornerUpLeftIcon size={13} />
          回到顶部
        </button>
      </header>
      <div className="preview-groups" role="toolbar" aria-label="项目分组">
        {groups.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={group === name}
            onClick={() => {
              viewport.current?.scrollTo({ top: 0 });
              setGroup(name);
            }}
          >
            {name === "全部" && <LayoutGridIcon size={12} />}
            {name}
          </button>
        ))}
      </div>
      <SidebarScrolledProjects contentRef={content} label="已卷出的项目" projects={shown} />
      <div
        ref={viewport}
        className="preview-viewport"
        data-slot="scroll-area-viewport"
        tabIndex={0}
        aria-label="项目列表"
        role="region"
      >
        <div ref={content}>
          <ul>
            {shown.map((project) => (
              <Fragment key={project.rowId}>
                <li>
                  <button
                    className="folder"
                    type="button"
                    data-sidebar-row={project.rowId}
                    aria-label={project.displayName}
                    aria-expanded={!collapsed.has(project.rowId)}
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current);
                        if (next.has(project.rowId)) next.delete(project.rowId);
                        else next.add(project.rowId);
                        return next;
                      })
                    }
                  >
                    {project.icon}
                    {project.displayName}
                    <ChevronDownIcon size={13} />
                  </button>
                </li>
                {!collapsed.has(project.rowId) &&
                  project.sessions.map((title) => (
                    <li className="session" key={title}>
                      {title}
                    </li>
                  ))}
              </Fragment>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
