
import argparse
import html
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

os.environ.setdefault("OMP_NUM_THREADS", "4")
import ctranslate2
import sentencepiece

HAN = re.compile(r"[\u3400-\u9fff]")
WORD = re.compile(r"[A-Za-z]{2,}")
TECH = re.compile(r"(?<![A-Za-z0-9])(?:GitHub|OpenAI|OpenCode|Codex|ChatGPT|GPT(?:[- ](?:Image[- ]?2|[0-9][A-Za-z0-9.-]*))?|Claude(?:[- ](?:Code|Opus|Sonnet|Haiku))?|Google|Gemini|DeepSeek|Qwen|Llama|Runway|Midjourney|Nano Banana(?: Pro)?|YouMind|AIHOT|World Monitor|React|Next\.js|Vue|Node\.js|TypeScript|JavaScript|Python|Rust|WebGL|Photoshop|NVIDIA|GeForce|AGI|AIGC|API|AI|MCP|SEO|UI|UX|GPU|CPU|LNG|F-35|HDR|DSLR|JPEG|PNG|RGB|CMYK|[248]K|[0-9]+(?:mm|fps)|https?://\S+)(?![A-Za-z0-9])", re.I)
LINES = re.compile(r"(\n|\r|\t)")
SENTENCES = re.compile(r"(?<=[.!?;]) +")
NAV_STYLE = re.compile(r"^(?:[\d.:\-+ /#%×_{},\[\]\(\)\"$=]+|@\w+|https?://\S+)$")

class Translator:
    def __init__(self, path):
        self.sp = sentencepiece.SentencePieceProcessor(model_file=str(path / "sentencepiece.model"))
        self.engine = ctranslate2.Translator(str(path / "model"), device="cpu", compute_type="int8", inter_threads=1, intra_threads=4)
        self.mutex = Lock()
        self.cache = {}

    def protect(self, text):
        terms = []
        def swap(match):
            terms.append(match.group(0))
            return " QZX" + str(len(terms) - 1) + "XZQ "
        return TECH.sub(swap, html.unescape(text)), terms

    def needs(self, value):
        core = TECH.sub("", value)
        if not WORD.search(core) or NAV_STYLE.fullmatch(value.strip()):
            return False
        chinese = len(HAN.findall(core))
        english = len(WORD.findall(core))
        return english > 0 and (not chinese or english > 2 and chinese < english * 5)

    def translate(self, values):
        todo = list(dict.fromkeys(x for x in values if self.needs(x) and x not in self.cache))
        if not todo:
            return
        with self.mutex:
            for start in range(0, len(todo), 110):
                raw = todo[start:start + 110]
                protected = [self.protect(x) for x in raw]
                tokens = [self.sp.encode(t, out_type=str) for t, _ in protected]
                translated = self.engine.translate_batch(
                    tokens, beam_size=1, batch_type="tokens", max_batch_size=1000,
                    max_input_length=480, max_decoding_length=450,
                    no_repeat_ngram_size=5,
                )
                for before, result, (_, terms) in zip(raw,translated,protected):
                    text = self.sp.decode(result.hypotheses[0]).strip()
                    if terms:
                        for index, term in enumerate(terms):
                            pattern = r"q\s*z\s*x\s*" + str(index) + r"\s*x\s*z\s*q"
                            text = re.sub(pattern, lambda _: term, text, flags=re.I)
                    if not text or "⁇" in text or "QZX" in text.upper() or any(term not in text for term in terms) or not HAN.search(text):
                        fallback = self.engine.translate_batch([self.sp.encode(before, out_type=str)], beam_size=1)[0]
                        fallback_text = self.sp.decode(fallback.hypotheses[0]).strip()
                        self.cache[before] = fallback_text if HAN.search(fallback_text) and "⁇" not in fallback_text else None
                        continue
                    self.cache[before] = text

    def segments(self, text):
        for line in LINES.split(text):
            if not self.needs(line):
                yield line, False
                continue
            indent = re.match(r"^\s*(?:[-*#>]+\s+|\d+[.)]\s+)?", line).group()
            clean = line[len(indent):].rstrip()
            yield indent, False
            if self.sp.get_piece_size() and len(clean) > 550:
                parts = SENTENCES.split(clean)
                for i, sentence in enumerate(parts):
                    if i: yield " ", False
                    if len(sentence) > 900:
                        words = sentence.split(" ")
                        if len(words) > 50:
                            for start in range(0,len(words),60):
                                if start: yield " ", False
                                yield " ".join(words[start:start+60]), True
                        else:
                            yield sentence, True
                    else:
                        yield sentence, True
            else:
                yield clean, True

    def strings(self, text):
        return (value for value, translated in self.segments(text) if translated)

    def render(self, text):
        return "".join((self.cache.get(value) or value) if translated else value
                       for value, translated in self.segments(text)).replace("▁", " ").strip()


def serve(port, engine):
    origins = {"http://127.0.0.1:3188", "http://127.0.0.1:3211", "http://localhost:3188", "http://localhost:3211"}

    class Handler(BaseHTTPRequestHandler):
        def is_local_request(self):
            return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"} and (
                not self.headers.get("Origin") or self.headers.get("Origin") in origins
            )

        def log_message(self, *_args):
            return
        def reply(self, status, value):
            content = json.dumps(value,ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type","application/json; charset=utf-8")
            self.send_header("Content-Length",str(len(content)))
            origin=self.headers.get("Origin")
            if origin in origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "POST")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            self.wfile.write(content)
        def do_OPTIONS(self):
            self.reply(200 if self.is_local_request() else 403,{})
        def do_POST(self):
            if not self.is_local_request():
                self.reply(403,{})
                return
            if self.path != "/translate":
                self.reply(404,{})
                return
            try:
                size=int(self.headers.get("Content-Length",0))
                if not 0 < size <= 150000:
                    self.reply(413,{})
                    return
                values=json.loads(self.rfile.read(size))
                if not isinstance(values,list) or len(values)>200 or not all(isinstance(x,str) and len(x)<=2500 for x in values):
                    self.reply(400,{})
                    return
                if len(engine.cache)>10000: engine.cache.clear()
                engine.translate(v for text in values for v in engine.strings(text))
                self.reply(200,{v:engine.render(v) for v in values if HAN.search(engine.render(v))})
            except (ValueError,RuntimeError):
                self.reply(503,{})
    ThreadingHTTPServer(("127.0.0.1",port),Handler).serve_forever()

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--port", default=3196, type=int)
    args=parser.parse_args()
    translator=Translator(args.directory / "translate-en_zh-1_9")
    serve(args.port,translator)

