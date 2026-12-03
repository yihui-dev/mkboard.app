import { loader, source } from "fumadocs-core/source";
import type { Item, Node } from "fumadocs-core/page-tree";
import { defaultLocale, isLocale, localizePath, type Locale } from "./i18n";

export type DocsContentSlug = "intro" | "install" | "start" | "agents" | "workflow";

type DocsPageData = {
  title: string;
  navTitle: string;
  description: string;
  contentSlug: DocsContentSlug;
};

type DocsMetaData = {
  title: string;
  root: boolean;
  pages: string[];
};

type DocsVirtualPage = {
  type: "page";
  path: string;
  slugs: string[];
  data: DocsPageData;
};

type DocsVirtualMeta = {
  type: "meta";
  path: string;
  data: DocsMetaData;
};

type DocsNavigationItem = {
  href: string;
  label: string;
  contentSlug: DocsContentSlug;
};

const docsPages: DocsVirtualPage[] = [
  {
    type: "page",
    path: "index.en.mdx",
    slugs: [],
    data: {
      title: "Overview",
      navTitle: "Overview",
      description: "Understand how MkBoard combines local CLI Agents, 4K motion rendering, BYOK media models, and synced voiceover review.",
      contentSlug: "intro"
    }
  },
  {
    type: "page",
    path: "install.en.mdx",
    slugs: ["install"],
    data: {
      title: "Installation & Runtime",
      navTitle: "Installation",
      description: "Download signed installers from GitHub Releases and verify the bundled 4K video runtime.",
      contentSlug: "install"
    }
  },
  {
    type: "page",
    path: "start.en.mdx",
    slugs: ["start"],
    data: {
      title: "5-Step Quickstart Tutorial",
      navTitle: "Quickstart Tutorial",
      description: "Walk through creating a project, drafting scripts, parsing storyboards, previewing synced voiceovers, and exporting assets.",
      contentSlug: "start"
    }
  },
  {
    type: "page",
    path: "agents.en.mdx",
    slugs: ["agents"],
    data: {
      title: "CLI Agents, BYOK & MCP",
      navTitle: "Agents, BYOK & MCP",
      description: "Connect Codex CLI, Claude Code, Antigravity, Cursor, local BYOK API keys, and MkBoard's MCP bridge.",
      contentSlug: "agents"
    }
  },
  {
    type: "page",
    path: "workflow.en.mdx",
    slugs: ["workflow"],
    data: {
      title: "Synced Preview, Mobile Sync & Export",
      navTitle: "Preview, Sync & Export",
      description: "Review storyboards with ElevenLabs v4 voiceovers, sync to mobile via LAN or Cloudflare R2, and export to your NLE.",
      contentSlug: "workflow"
    }
  },
  {
    type: "page",
    path: "index.zh.mdx",
    slugs: [],
    data: {
      title: "产品概览",
      navTitle: "产品概览",
      description: "了解开源、本地优先的 MkBoard 如何串联本机 CLI Agent、4K 动效引擎、BYOK 模型与配音审片。",
      contentSlug: "intro"
    }
  },
  {
    type: "page",
    path: "install.zh.mdx",
    slugs: ["install"],
    data: {
      title: "安装与运行环境",
      navTitle: "安装与环境",
      description: "从 GitHub Releases 获取各平台安装包，并验证内置 4K 视频渲染运行时。",
      contentSlug: "install"
    }
  },
  {
    type: "page",
    path: "start.zh.mdx",
    slugs: ["start"],
    data: {
      title: "五步实战教程",
      navTitle: "五步实战教程",
      description: "从创建项目、编写脚本、AI 拆镜生成到全屏连播与资产导出，完整跑通一条视频工程。",
      contentSlug: "start"
    }
  },
  {
    type: "page",
    path: "agents.zh.mdx",
    slugs: ["agents"],
    data: {
      title: "本地 Agent、BYOK 密钥与 MCP",
      navTitle: "Agent、BYOK 与 MCP",
      description: "连接 Codex CLI、Claude Code、Antigravity 等本机 Agent，配置生图/生视频/ElevenLabs 密钥与 MCP 服务。",
      contentSlug: "agents"
    }
  },
  {
    type: "page",
    path: "workflow.zh.mdx",
    slugs: ["workflow"],
    data: {
      title: "音画连播、手机同步与导出",
      navTitle: "连播、同步与导出",
      description: "使用 ElevenLabs v4 零跳帧演示、局域网 / Cloudflare R2 手机扫码审片，并导出至剪辑软件。",
      contentSlug: "workflow"
    }
  }
];

const docsMetas: DocsVirtualMeta[] = [
  {
    type: "meta",
    path: "meta.en.json",
    data: {
      title: "MkBoard Docs",
      root: true,
      pages: ["index", "install", "start", "agents", "workflow"]
    }
  },
  {
    type: "meta",
    path: "meta.zh.json",
    data: {
      title: "MkBoard 文档",
      root: true,
      pages: ["index", "install", "start", "agents", "workflow"]
    }
  }
];

export const docsSource = loader(source({ pages: docsPages, metas: docsMetas }), {
  baseUrl: "/docs",
  i18n: {
    languages: ["en", "zh"],
    defaultLanguage: defaultLocale,
    hideLocale: "default-locale",
    parser: "dot",
    fallbackLanguage: "en"
  },
  url: (slugs, locale) => {
    const activeLocale = isLocale(locale) ? locale : defaultLocale;
    const path = slugs.length > 0 ? `/docs/${slugs.join("/")}` : "/docs";
    return localizePath(path, activeLocale);
  }
});

export function docsPathForContentSlug(contentSlug: DocsContentSlug, locale: Locale) {
  return localizePath(contentSlug === "intro" ? "/docs" : `/docs/${contentSlug}`, locale);
}

export function getDocsNavigation(locale: Locale): DocsNavigationItem[] {
  return collectPageNodes(docsSource.getPageTree(locale).children)
    .map((node) => {
      const page = docsSource.getNodePage(node, locale);
      if (!page) return null;

      return {
        href: page.url,
        label: page.data.navTitle,
        contentSlug: page.data.contentSlug
      };
    })
    .filter((item): item is DocsNavigationItem => item !== null);
}

function collectPageNodes(nodes: Node[]): Item[] {
  const items: Item[] = [];

  for (const node of nodes) {
    if (node.type === "page") {
      items.push(node);
      continue;
    }

    if (node.type === "folder") {
      if (node.index) items.push(node.index);
      items.push(...collectPageNodes(node.children));
    }
  }

  return items;
}
