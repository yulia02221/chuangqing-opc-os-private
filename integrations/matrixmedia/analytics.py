
"""Read authorized creator dashboards. Selectors adapted from Maitian (MIT)."""

from datetime import datetime, timezone
import json
import math
import re
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse

from patchright.sync_api import Error, sync_playwright

PLATFORMS = {
    "bilibili": ("https://member.bilibili.com/platform/home", "https://member.bilibili.com/platform/upload-manager/article"),
    "douyin": ("https://creator.douyin.com/creator-micro/home", "https://creator.douyin.com/creator-micro/content/manage"),
    "xiaohongshu": ("https://creator.xiaohongshu.com/statistics/fans-data", "https://creator.xiaohongshu.com/new/note-manager"),
    "kuaishou": ("https://cp.kuaishou.com/", "https://cp.kuaishou.com/article/manage/video"),
    "tencent": ("https://channels.weixin.qq.com/platform/statistic/follower", "https://channels.weixin.qq.com/platform/post/list"),
}

LOGIN_FORM = re.compile(r"请先登录|扫码登录|微信扫码登录|手机验证码登录|手机号登录|登录后查看|登录创作者")
BLOCKED = re.compile(r"安全限制|访问受限|当前网络存在风险|访问过于频繁|请完成安全验证|请完成验证")
METRICS = ("views", "likes", "comments", "favorites", "shares")

DOUYIN_WORKS = """() => Array.from(document.querySelectorAll('[class*=video-card-info]')).slice(0,30).flatMap(card => {
  let fiber = card[Object.keys(card).find(key => key.startsWith('__reactFiber'))];
  for (let i=0; i<25 && fiber; i++, fiber=fiber.return) {
    const video=Object.values(fiber.memoizedProps || {}).find(x=>x && typeof x==='object' && x.aweme_id && x.desc!==undefined);
    if (!video) continue;
    const t=Number(video.publish_time || video.create_time || 0);
    if (!/^[0-9]+$/.test(String(video.aweme_id)) || !video.statistics || video.status?.in_reviewing || !t || t*1000 > Date.now()) return [];
    const s=video.statistics;
    return [{id:String(video.aweme_id), title:String(video.item_title || video.desc || '抖音作品'), url:'https://www.douyin.com/video/'+video.aweme_id,
      publishedAt:new Date(t*1000).toISOString(),views:s.play_count,likes:s.digg_count,comments:s.comment_count,favorites:s.collect_count,shares:s.share_count}];
  }
  return [];
})"""

XHS_WORKS = r"""() => Array.from(document.querySelectorAll('.note-card')).slice(0,30).flatMap(card => {
  let id;
  try { id = JSON.parse(card.getAttribute('data-impression')).noteTarget.value.noteId; } catch { return []; }
  const text=card.innerText || '';
  const title=card.querySelector('.note-card__title')?.innerText.trim();
  if (!title || !/^[\w-]+$/.test(String(id)) || /审核中|审核未通过|定时发布|笔记未通过|未发布|已删除|草稿/.test(text)) return [];
  const [views,comments,likes,favorites,shares]=Array.from(card.querySelectorAll('.note-card__stat'),element=>element.innerText.trim());
  return [{id,title,url:'https://www.xiaohongshu.com/explore/'+id,publishedAt:(text.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)||[])[0]||'',
    views,comments,likes,favorites,shares}];
})"""

KUAISHOU_WORKS = r"""() => {
  const rows=new Map();
  for(const anchor of document.querySelectorAll('a[href]')){
    const link=new URL(anchor.href,location.href), id=link.pathname.match(/\/(?:short-video|photo)\/([\w-]+)/)?.[1];
    if (!id || !/(^|\.)kuaishou\.com$/.test(link.hostname)) continue;
    let card=anchor;
    for(let n=0; n<6 && card && !/播放|点赞/.test(card.innerText || ''); n++) card=card.parentElement;
    const text=card?.innerText || '';
    if(!text || /审核中|草稿|未发布/.test(text)) continue;
    const get=(label)=>text.match(new RegExp(label+'(?:量|数)?\\s*[:：]?\\s*([\\d.,]+\\s*[万亿KkMm]?)'))?.[1];
    const title=anchor.innerText.trim() || anchor.getAttribute('title') || text.split('\n').find(t=>t.trim().length>=4);
    if(title) rows.set(id,{id,title,url:link.href,publishedAt:(text.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)||[])[0]||'',
      views:get('播放'),likes:get('点赞'),comments:get('评论'),shares:get('分享')});
    if(rows.size>=30) break;
  }
  return Array.from(rows.values());
}"""

CHANNELS_FOLLOWERS = r"""() => {
  const root = document.querySelector('wujie-app')?.shadowRoot || document;
  const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const parts=[];
  for(let node;node=walk.nextNode();) {
    if(!/STYLE|SCRIPT/.test(node.parentElement?.tagName||'')&&node.textContent.trim()) parts.push(node.textContent.trim());
  }
  const text=parts.join(' | ');
  return { total: (text.match(/关注者总数 \| ([\d,.万亿]+)/)||[])[1],
    history: [...text.matchAll(/(\d{4})\/(\d{1,2})\/(\d{1,2}) \| (-?[\d,]+) \| ([\d,]+) \| ([\d,]+) \| ([\d,]+)/g)]
      .map(m=>({day:m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0'),total:m[7]}))
  };
}"""

CHANNELS_WORKS = r"""() => {
  const root=document.querySelector('wujie-app')?.shadowRoot || document;
  return Array.from(root.querySelectorAll('.post-feed-item')).slice(0,30).flatMap(card=>{
    const text=card.innerText || '', title=text.split('\n').find(x=>x.trim());
    if(!title || /审核中|草稿|未发布/.test(text))return [];
    const id=card.getAttribute('data-id') || card.getAttribute('data-post-id') || '';
    const publishedAt=(text.match(/\d{4}[-/]\d{1,2}[-/]\d{1,2} \d{2}:\d{2}/)||[])[0]||'';
    if(!id&&!publishedAt)return [];
    const stats={};
    for(const cell of card.querySelectorAll('.data-item')) {
      const source=cell.innerHTML;
      const key=/eyes/.test(source)?'views':/outlined-like/.test(source)?'likes':/comment/.test(source)?'comments':/icon-share/.test(source)?'shares':'';
      if(key)stats[key]=cell.innerText.trim();
    }
    return [{id:id||title+'@'+publishedAt,title,publishedAt,...stats}];
  });
}"""

BILIBILI_WORKS = r"""() => fetch('/x/web/archives?status=pubed&pn=1&ps=30&coop=1',{credentials:'include',signal:AbortSignal.timeout(4500)})
  .then(r=>r.ok?r.json():null).then(x=>(x?.data?.arc_audits||[]).flatMap(row=>{
    const a=row.Archive, s=row.stat;
    if(!a||!s||!/^BV[0-9A-Za-z]+$/.test(a.bvid))return [];
    const time=Number(a.pubtime||a.pubdate||a.ctime||0);
    return [{id:a.bvid,title:a.title,url:'https://www.bilibili.com/video/'+a.bvid,
      publishedAt:time>0?new Date(time*1000).toISOString():'',
      views:s.view,likes:s.like,comments:s.reply,favorites:s.favorite,shares:s.share}];
  }))"""

WORK_READERS = {"bilibili": BILIBILI_WORKS, "douyin": DOUYIN_WORKS, "xiaohongshu": XHS_WORKS, "kuaishou": KUAISHOU_WORKS, "tencent": CHANNELS_WORKS}


def count(value):
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        n = value if math.isfinite(value) and value >= 0 else None
    else:
        match = re.fullmatch(r"([\d.]+)\s*([万萬亿億kKmMwW]?)", str(value or "").replace(",", "").strip())
        if not match:
            return None
        try:
            n = float(match[1]) * {"万": 1e4, "萬": 1e4, "亿": 1e8, "億": 1e8, "k": 1e3, "m": 1e6, "w": 1e4, "": 1}[match[2].lower()]
        except ValueError:
            return None
    return round(n) if n is not None and 0 <= n <= 9007199254740991 else None


def summary(page, platform):
    if platform == "bilibili":
        return {"total": page.evaluate("() => fetch('/x/web/index/stat',{credentials:'include',signal:AbortSignal.timeout(4500)}).then(r=>r.ok?r.json():null).then(x=>x?.data?.total_fans??null)")}
    if platform == "douyin":
        return {"total": page.evaluate("() => fetch('/web/api/media/user/info/',{credentials:'include',signal:AbortSignal.timeout(4500)}).then(r=>r.ok?r.json():null).then(x=>x?.user?.follower_count??null)")}
    if platform == "xiaohongshu":
        return page.evaluate("""() => fetch('/api/galaxy/creator/data/fans/overall_new',{credentials:'include',signal:AbortSignal.timeout(4500)}).then(r=>r.ok?r.json():null).then(x=>{
          const d=x?.data?.thirty;if(!d)return {};
          return {total:d.fans_count,history:(d.fans_list||[]).map(i=>{
            const t=typeof i.date==='number'?(i.date<1e12?i.date*1000:i.date):Date.parse(i.date);
            return {day:Number.isFinite(t)?new Date(t+28800000).toISOString().slice(0,10):'',total:i.count};
          })};
        })""")
    if platform == "tencent":
        return page.evaluate(CHANNELS_FOLLOWERS)
    text = page.locator("body").inner_text(timeout=2500)
    match = re.search(r"(?:粉丝总数|粉丝数|粉丝)\s*[:：]?\s*([\d,.]+\s*[万亿KkMm]?)", text)
    return {"total": match[1] if match else None}


def page_status(page):
    if re.search(r"/(?:login|passport)(?:[/#?]|$)", urlparse(page.url).path):
        return "needs_login"
    try:
        text = page.locator("body").inner_text(timeout=2000)[:16000]
    except Error:
        return None
    if BLOCKED.search(text):
        return "restricted"
    if LOGIN_FORM.search(text):
        return "needs_login"
    return None


def clean_result(result, works):
    history = []
    for row in (result.get("history") or [])[:120]:
        total = count(row.get("total"))
        if total is not None and re.fullmatch(r"\d{4}-\d{2}-\d{2}", row.get("day") or ""):
            history.append({"day": row["day"], "total": total})
    records = []
    for work in works[:30]:
        values = {key: count(work.get(key)) for key in METRICS}
        if not any(value is not None for value in values.values()):
            continue
        records.append({
            "id": str(work["id"])[:180], "title": str(work.get("title") or "")[:350],
            "url": str(work.get("url") or "")[:1950], "publishedAt": str(work.get("publishedAt") or "")[:100], **values,
        })
    return {"total": count(result.get("total")), "history": history, "works": records}


def collect(platform, state: Path):
    if platform not in PLATFORMS:
        return {"status": "unavailable"}
    cookie = state / "cookies" / f"{platform}_account.json"
    if not cookie.is_file():
        return {"status": "needs_login"}
    with sync_playwright() as browser_runtime:
        browser = browser_runtime.chromium.launch(headless=True)
        try:
            profile = json.loads(cookie.read_text(encoding="utf-8"))
            context = browser.new_context(storage_state=profile, locale="zh-CN", timezone_id="Asia/Shanghai")
            page = context.new_page()
            page.set_default_timeout(3500)
            seats = PLATFORMS[platform]
            results = {}
            works = []
            signals = []
            for phase, url in enumerate(seats):
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=15000)
                    for _ in range(4):
                        page.wait_for_timeout(1200)
                        try:
                            if phase == 0:
                                results = summary(page, platform)
                                if count(results.get("total")) is not None:
                                    break
                            else:
                                # The creator page attaches rendered card data in its main JavaScript world.
                                works = page.evaluate(WORK_READERS[platform], isolated_context=platform != "douyin") or []
                                if works:
                                    break
                        except Error:
                            continue
                        if page_status(page) in ("needs_login", "restricted"):
                            break
                    signals.append(page_status(page))
                except Error:
                    continue
            result = clean_result(results, works)
            if result["total"] is not None or result["works"]:
                return {"status": "ok", **result}
            if "restricted" in signals:
                return {"status": "restricted"}
            return {"status": "needs_login" if "needs_login" in signals else "no_metrics"}
        finally:
            browser.close()


def bilibili_login(state: Path):
    """Present the QR from Bilibili's login page and save only an authorized session."""
    cookies = state / "cookies"
    cookies.mkdir(mode=0o700, parents=True, exist_ok=True)
    with sync_playwright() as browser_runtime:
        browser = browser_runtime.chromium.launch(headless=True)
        try:
            context = browser.new_context(locale="zh-CN", timezone_id="Asia/Shanghai")
            page = context.new_page()
            page.goto("https://passport.bilibili.com/login", wait_until="domcontentloaded", timeout=25000)
            qr = page.locator(".login-scan__qrcode img").first
            qr.wait_for(state="visible", timeout=25000)
            page.wait_for_function("document.querySelector('.login-scan__qrcode img')?.naturalWidth > 0", timeout=10000)
            temporary = cookies / "bilibili_qrcode.tmp"
            screenshot = qr.screenshot(type="png", timeout=8000)
            temporary.write_bytes(screenshot)
            temporary.replace(cookies / "bilibili_login.png")
            deadline = monotonic() + 170
            while monotonic() < deadline:
                if any(cookie["name"] == "SESSDATA" and cookie["value"]
                       for cookie in context.cookies("https://www.bilibili.com/")):
                    context.storage_state(path=str(cookies / "bilibili_account.json"))
                    print("login flow completed: bilibili")
                    return 0
                page.wait_for_timeout(1500)
            return 1
        finally:
            browser.close()
