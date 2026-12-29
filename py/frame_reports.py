"""Frame rate reports sent from a page's panel (js/frame-metrics.js; Dave, 24 Dec: "the page saves the report to the server for you to retrieve"),
kept in frame-reports.jsonl beside world.json, outside the app's own files (a deploy never touches it) and never served.

  POST /frame-report { text }     → { saved: "14:05:09" }     from this site's own pages only; plain text, no name or address kept

To read them, the newest last:   python3 py/frame_reports.py ../frame-reports.jsonl [how many]
"""
import json, os, sys, threading, time

LONGEST, KEEP, A_MINUTE = 4000, 200, 20


class FrameReports:
    def __init__(self, root): self.path, self.lock, self.lately = os.path.join(root, 'frame-reports.jsonl'), threading.Lock(), []

    def add(self, m, now=None):
        """→ (status, answer)"""
        text = m.get('text') if isinstance(m, dict) else None
        if not isinstance(text, str) or not text.strip() or len(text) > LONGEST: return 400, {'why': 'Not a report'}
        text = ''.join(c for c in text if c == '\n' or c.isprintable()); now = now or time.time()
        with self.lock:
            self.lately = [t for t in self.lately if now - t < 60]
            if len(self.lately) >= A_MINUTE: return 429, {'why': 'Too many reports just now: try again in a minute'}
            self.lately.append(now); old = read(self.path); line = {'at': time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(now)), 'text': text}
            if len(old) < 2 * KEEP:
                with open(self.path, 'a', encoding='utf-8') as f: f.write(json.dumps(line, ensure_ascii=False) + '\n')
            else:
                with open(self.path + '.new', 'w', encoding='utf-8') as f: f.writelines(json.dumps(x, ensure_ascii=False) + '\n' for x in [*old[1 - KEEP:], line])
                os.replace(self.path + '.new', self.path)
        return 200, {'saved': line['at'][11:]}


def read(path):
    out = []
    try:
        with open(path, encoding='utf-8') as f:
            for l in f:
                try: x = json.loads(l); out.append({'at': str(x['at']), 'text': str(x['text'])})
                except (ValueError, KeyError, TypeError): pass
    except FileNotFoundError: pass
    return out


if __name__ == '__main__':
    for x in read(sys.argv[1])[-int(sys.argv[2]) if len(sys.argv) > 2 else -10:]: print(f"==== {x['at']}\n{x['text']}\n")
