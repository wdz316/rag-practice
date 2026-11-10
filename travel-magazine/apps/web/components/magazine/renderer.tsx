"use client";

import { API_ORIGIN, Block, Magazine, MagazinePage } from "@/lib/api";

export function photoUrl(magazine: Magazine, assetId: string): string | null {
  const image = magazine.images[assetId];
  return image ? `${API_ORIGIN}${image.url}` : null;
}

export function CopyText({ copy }: { copy: { text: string; fact_level: string } }) {
  const inferred = copy.fact_level === "inference";
  return (
    <span className={inferred ? "inferred" : undefined} title={inferred ? "AI 推断，非确定事实" : undefined}>
      {copy.text}
    </span>
  );
}

function Photo({
  magazine,
  assetId,
  slot,
  caption,
}: {
  magazine: Magazine;
  assetId: string;
  slot: string;
  caption?: { text: string; fact_level: string };
}) {
  const url = photoUrl(magazine, assetId);
  if (!url) return null;
  return (
    <figure className={`photo photo--${slot}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={caption?.text ?? ""} loading="eager" />
      {caption ? (
        <figcaption>
          <CopyText copy={caption} />
        </figcaption>
      ) : null}
    </figure>
  );
}

function BlockView({ magazine, block }: { magazine: Magazine; block: Block }) {
  switch (block.type) {
    case "kicker":
      return (
        <p className="kicker">
          <CopyText copy={block.text} />
        </p>
      );
    case "heading":
      return (
        <h2 className={`h${block.level}`}>
          <CopyText copy={block.text} />
        </h2>
      );
    case "lede":
      return (
        <p className="lede">
          <CopyText copy={block.text} />
        </p>
      );
    case "paragraph":
      return (
        <p className="body">
          <CopyText copy={block.text} />
        </p>
      );
    case "photo":
      return <Photo magazine={magazine} assetId={block.assetId} slot={block.slot} caption={block.caption} />;
    case "photoGrid":
      return (
        <div className={`grid grid--${block.layout}`}>
          {block.assetIds.map((id) => (
            <Photo key={id} magazine={magazine} assetId={id} slot="grid" />
          ))}
        </div>
      );
    case "facts":
      return (
        <dl className="facts">
          {block.items.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      );
    case "list":
      return (
        <ul className="schedule">
          {block.items.map((item) => (
            <li key={item.label}>
              <span className="when">{item.label}</span>
              <span className="what">{item.text}</span>
            </li>
          ))}
        </ul>
      );
    case "route":
      return (
        <ol className="route">
          {block.items.map((item, index) => (
            <li key={`${item.day}-${index}`}>
              <span className="when">
                {item.day}
                <em>{item.time}</em>
              </span>
              <span className="dot" aria-hidden />
              <span className="place">
                {item.label}
                {item.detail ? <i>{item.detail}</i> : null}
              </span>
            </li>
          ))}
        </ol>
      );
    case "divider":
      return <hr className="rule" />;
    default:
      return null;
  }
}

function hasInference(block: Block): boolean {
  // 大标题（书名/章节名）是编辑命名，不算「把推断当事实」，不触发页脚提示
  if (block.type === "heading" && block.level <= 2) return false;
  if ("text" in block && block.text && typeof block.text === "object") {
    return block.text.fact_level === "inference";
  }
  return false;
}

function Page({ magazine, page }: { magazine: Magazine; page: MagazinePage }) {
  const hasPhoto = page.blocks.some(
    (block) =>
      (block.type === "photo" && Boolean(block.assetId)) ||
      (block.type === "photoGrid" && block.assetIds.length > 0),
  );
  // 没有配图时不能套「满版图」样式（白字会落在白底上，整页变空白）
  const variant =
    page.page_type === "cover"
      ? "page--cover"
      : page.page_type === "day_opening"
        ? hasPhoto
          ? "page--day"
          : "page--day-plain"
        : "";
  // 正文不再逐行画虚线下划线（会变成作业本横线），改为页脚统一说明
  const inferred = page.blocks.some(hasInference);
  return (
    <section className={`page ${variant}`} id={`page-${page.index + 1}`}>
      {page.blocks.map((block, index) => (
        <BlockView key={index} magazine={magazine} block={block} />
      ))}
      {inferred ? <span className="page-note">本页含 AI 推断</span> : null}
      <span className="folio">{page.index + 1}</span>
    </section>
  );
}

export function Book({ magazine }: { magazine: Magazine }) {
  return (
    <div className="book">
      {magazine.pages.map((page) => (
        <Page key={page.index} magazine={magazine} page={page} />
      ))}
    </div>
  );
}
