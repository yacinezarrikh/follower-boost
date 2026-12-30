#!/usr/bin/env python3
"""Follower Boost AI — collecteur quotidien (données publiques uniquement).

Lit les pages publiques de YouTube, reconstruit l'instantané intégré dans
index.html, et écrit un point d'historique par jour (90 jours conservés).

Aucune connexion à un compte, aucune action sur une plateforme, aucune clé.
"""
import json, os, re, sys, time, datetime, urllib.request, urllib.error, xml.etree.ElementTree as ET

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/122.0 Safari/537.36')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, 'index.html')
HIST_DIR = os.path.join(ROOT, 'data', 'history')
OWN_HANDLE = 'seerahlight'
CHANNEL_ID = 'UCjimKj7v9d-iPS2ncoLy6RQ'
COMPETITORS = ['@TowardsEternity', '@LearnWithZakaria', '@YasirQadhi', '@bayyinah', '@assimalhakeem']
QUERIES = ['السيرة النبوية', 'seerah of the prophet', 'قصة النبي محمد']

# Instagram n'expose ni vues ni likes aux visiteurs non connectes, et bloque les
# appels serveur : on conserve le dernier releve verifie a la main.
DEFAULT_INSTAGRAM = {
    'handle': 'lightseerah',
    'url': 'https://www.instagram.com/lightseerah/',
    'name': 'Seerah Light',
    'followers': 0,
    'following': 0,
    'posts': 12,
    'bio': '',
    'verifiedAt': '2026-12-29T18:49:00Z',
    'method': 'public profile page (logged out)',
    'note': 'Instagram hides likes, views and reach from logged-out visitors; follower and post counts are public.',
}


def get(url, timeout=40, attempts=3):
    """Fetch a public page, with retries: YouTube answers 503 under load."""
    last = None
    for i in range(attempts):
        req = urllib.request.Request(url, headers={
            'User-Agent': UA,
            'Accept-Language': 'en-US,en;q=0.9',
        })
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode('utf-8', 'ignore')
        except Exception as e:
            last = e
            if i < attempts - 1:
                time.sleep(3 + 4 * i)
    raise last


def walk(o):
    if isinstance(o, dict):
        yield o
        for v in o.values():
            yield from walk(v)
    elif isinstance(o, list):
        for v in o:
            yield from walk(v)


def initial_data(html):
    m = re.search(r'var ytInitialData = (\{.*?\});</script>', html, re.S)
    if not m:
        m = re.search(r'ytInitialData"\]\s*=\s*(\{.*?\});', html, re.S)
    return json.loads(m.group(1)) if m else None


def header_stats(handle, attempts=2):
    """subscribers / videos from the channel page header."""
    out = {}
    for attempt in range(attempts):
        try:
            html = get('https://www.youtube.com/%s' % handle)
        except Exception:
            continue
        d = initial_data(html)
        if not d:
            continue
        for o in walk(d):
            ph = o.get('pageHeaderViewModel')
            if not ph:
                continue
            label, texts = '', []
            for row in ph.get('metadata', {}).get('contentMetadataViewModel', {}).get('metadataRows', []):
                for p in row.get('metadataParts', []):
                    if p.get('accessibilityLabel'):
                        label = p['accessibilityLabel']
                    c = (p.get('text') or {}).get('content')
                    if c:
                        texts.append(c)
            ms = re.search(r'([0-9.,]+(?:\s*(?:million|thousand|K|M))?)\s*subscriber', label, re.I)
            mv = re.search(r'([0-9.,]+(?:\s*(?:million|thousand|K|M))?)\s*video', label, re.I)
            if ms:
                out['subscribers_text'] = compact(ms.group(1))
            if mv:
                out['videos_text'] = compact(mv.group(1))
            if not ms and len(texts) >= 2:
                m = re.match(r'^([0-9.,]+[KM]?)([0-9.,]+[KM]?)$', texts[-1])
                if m:
                    out['subscribers_text'] = m.group(1)
                    out['videos_text'] = m.group(2)
            break
        if out.get('subscribers_text'):
            break
    return out


def human_count(txt):
    """'4.19 million' -> 4190000, '1.1K' -> 1100, '36' -> 36"""
    if txt is None:
        return None
    t = str(txt).strip().lower().replace(',', '.')
    m = re.match(r'^([0-9.]+)\s*(million|thousand|m|k)?$', t)
    if not m:
        return None
    n = float(m.group(1))
    mult = {'million': 1e6, 'm': 1e6, 'thousand': 1e3, 'k': 1e3}.get(m.group(2) or '', 1)
    return int(round(n * mult))


def compact(txt):
    """normalise a count label for display: '4.19 million' -> '4.19M'"""
    n = human_count(txt)
    if n is None:
        return str(txt)
    if n >= 1e6:
        return ('%.2f' % (n / 1e6)).rstrip('0').rstrip('.') + 'M'
    if n >= 1e3:
        return ('%.1f' % (n / 1e3)).rstrip('0').rstrip('.') + 'K'
    return str(n)


def parse_count(txt):
    return human_count(txt)


def joined_date():
    html = get('https://www.youtube.com/@%s/about' % OWN_HANDLE)
    m = re.search(r'"joinedDateText":\{"content":"Joined ([^"]+)"', html)
    return m.group(1) if m else None


def log(msg):
    print('[collect] ' + str(msg), file=sys.stderr)


AGE_RE = re.compile(r'(\d+)\s*(mo|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)\b', re.I)
AGE_SECONDS = {'s': 1, 'sec': 1, 'second': 1, 'm': 60, 'min': 60, 'minute': 60,
               'h': 3600, 'hr': 3600, 'hour': 3600, 'd': 86400, 'day': 86400,
               'w': 604800, 'week': 604800, 'mo': 2592000, 'month': 2592000,
               'y': 31536000, 'yr': 31536000, 'year': 31536000}


def age_to_iso(age, now=None):
    """'8h ago' / '2 days ago' -> approximate ISO publish time (UTC)."""
    m = AGE_RE.search(age or '')
    if not m:
        return None
    now = now or datetime.datetime.utcnow()
    unit = m.group(2).lower().rstrip('s')
    delta = AGE_SECONDS.get(unit, AGE_SECONDS.get(unit[:2], 86400)) * int(m.group(1))
    return (now - datetime.timedelta(seconds=delta)).replace(microsecond=0).isoformat()


def watch_details(vid):
    """Exact views, likes and publish time straight from the public watch page.
    More precise than the RSS feed, which under-reports view counts and is
    currently refusing requests (503) anyway."""
    html = get('https://www.youtube.com/watch?v=%s' % vid, attempts=2)
    views = likes = published = None
    m = re.search(r'"videoViewCountRenderer":\{"viewCount":\{"simpleText":"([^"]+)"', html)
    if m:
        views = human_count(re.sub(r'\s*views?\s*$', '', m.group(1).strip(), flags=re.I))
    m = re.search(r'"likeCount":"?(\d[\d,]*)"?', html)
    if m:
        likes = int(m.group(1).replace(',', ''))
    if likes is None:
        # newer layouts only expose the like count inside the button's label
        m = re.search(r'like this video along with ([\d,.]+)\s*(thousand|million|[KM])?\s*other people?', html)
        if m:
            num = m.group(1) if m.group(2) else m.group(1).replace(',', '')
            likes = human_count((num + ' ' + (m.group(2) or '')).strip())
            likes = int(likes) if likes is not None else None
        elif re.search(r'like this video\b', html):
            likes = 0  # YouTube omits the count when nobody has liked the video yet
    m = re.search(r'"(?:uploadDate|publishDate)":"([^"]+)"', html)
    if m:
        try:
            dt = datetime.datetime.fromisoformat(m.group(1))
            published = dt.astimezone(datetime.timezone.utc).replace(microsecond=0).isoformat()
        except Exception:
            published = m.group(1)
    return views, likes, published


def videos_from_tab(prev_videos=None):
    """The 15 most recent uploads: list from the public /videos tab, numbers from
    each watch page. Falls back to the previous values for anything it cannot read."""
    tab = video_tab('@%s' % OWN_HANDLE)
    known = {v.get('id'): v for v in (prev_videos or [])}
    now = datetime.datetime.utcnow()
    out = []
    for t in tab[:15]:
        vid = t.get('id')
        k = known.get(vid) or {}
        views = likes = published = None
        try:
            views, likes, published = watch_details(vid)
        except Exception as e:
            log('watch page failed for %s (%s)' % (vid, e))
        out.append({
            'id': vid, 'title': t.get('title') or k.get('title') or '',
            'published': published or k.get('published') or age_to_iso(t.get('age'), now) or '',
            'views': int(views) if views is not None else int(t.get('views') or k.get('views') or 0),
            'likes': int(likes) if likes is not None else int(k.get('likes') or 0),
            'likesKnown': likes is not None,
            'format': t.get('format') or k.get('format') or fmt_key(t.get('title')),
            'estimated': not (published or k.get('published')),
        })
        time.sleep(0.3)
    return out


def collect_videos(prev_videos=None):
    """(videos, source). Never raises: the daily job must still produce data."""
    if not os.environ.get('FBA_FORCE_RSS'):
        try:
            vids = videos_from_tab(prev_videos)
            if vids:
                return vids, 'tab'
        except Exception as e:
            log('videos tab unavailable (%s) - trying the RSS feed' % e)
    try:
        return _rss_videos_raw(), 'rss'
    except Exception as e:
        log('rss feed unavailable (%s)' % e)
    log('no video source available - keeping the previous video list')
    return list(prev_videos or []), 'previous'


def _rss_videos_raw():
    xml = get('https://www.youtube.com/feeds/videos.xml?channel_id=%s' % CHANNEL_ID)
    root = ET.fromstring(xml)
    ns = {'a': 'http://www.w3.org/2005/Atom', 'yt': 'http://www.youtube.com/xml/schemas/2015',
          'media': 'http://search.yahoo.com/mrss/'}
    out = []
    for e in root.findall('a:entry', ns):
        title = (e.findtext('a:title', '', ns) or '').strip()
        published = e.findtext('a:published', '', ns)
        vid = e.findtext('yt:videoId', '', ns)
        views = e.find('media:group/media:community/media:statistics', ns)
        likes = e.find('media:group/media:community/media:starRating', ns)
        out.append({
            'id': vid, 'title': title, 'published': published,
            'views': int(views.get('views', 0)) if views is not None else 0,
            'likes': int(likes.get('count', 0)) if likes is not None else 0,
            'format': fmt_key(title),
        })
    return out


def fmt_key(title):
    s = title or ''
    if 'جلسة ذكر' in s:
        return 'dhikr'
    if 'الاستعداد لرمضان' in s:
        return 'ramadan'
    if 'مقتطف' in s:
        return 'clip'
    if s.startswith('Imam '):
        return 'scholars'
    if 'Seerah Light' in s and re.search(r'[\u0660-\u0669]', s):
        return 'seerah_ar'
    if 'Seerah Light' in s:
        return 'seerah_en'
    return 'other'


def video_tab(handle):
    d = None
    for attempt in range(3):
        html = get('https://www.youtube.com/%s/videos' % handle)
        d = initial_data(html)
        if d:
            break
        time.sleep(4 + 4 * attempt)
    out = []
    if not d:
        return out
    for o in walk(d):
        lv = o.get('lockupViewModel')
        if not lv:
            continue
        title, meta = None, []
        for inner in walk(lv):
            md = inner.get('lockupMetadataViewModel')
            if md:
                title = md.get('title', {}).get('content')
                for row in md.get('metadata', {}).get('contentMetadataViewModel', {}).get('metadataRows', []):
                    for p in row.get('metadataParts', []):
                        c = p.get('text', {}).get('content')
                        if c:
                            meta.append(c)
                break
        views = 0
        for txt in meta:
            if re.search(r'ago', txt or '', re.I):
                continue
            mview = re.match(r'^([0-9][0-9.,]*\s*(?:thousand|million|[kmb])?)\b', (txt or '').strip(), re.I)
            if mview:
                views = int(human_count(mview.group(1)) or 0)
                break
        out.append({'id': lv.get('contentId'), 'title': title or '', 'views': views,
                    'age': meta[1] if len(meta) > 1 else '', 'format': fmt_key(title or '')})
    return out


def search_top(query, limit=10):
    import urllib.parse
    url = ('https://www.youtube.com/results?search_query=' +
           urllib.parse.quote(query) + '&sp=CAMSAhAB')
    d = initial_data(get(url))
    out = []
    if not d:
        return out
    for o in walk(d):
        vr = o.get('videoRenderer')
        if vr:
            out.append({
                'id': vr.get('videoId'),
                'title': (vr.get('title', {}).get('runs') or [{}])[0].get('text'),
                'views': vr.get('viewCountText', {}).get('simpleText'),
                'published': vr.get('publishedTimeText', {}).get('simpleText'),
                'channel': (vr.get('ownerText', {}).get('runs') or [{}])[0].get('text'),
            })
            if len(out) >= limit:
                break
    return out


def read_current_snapshot():
    """The snapshot currently embedded in index.html (used for the Instagram block)."""
    try:
        html = open(INDEX, encoding='utf-8').read()
        m = re.search(r'window\.__SNAPSHOT__ = (\{.*?\});</script>', html, re.S)
        return json.loads(m.group(1)) if m else {}
    except Exception:
        return {}


def build_snapshot(prev):
    prev_yt = prev.get('youtube') or {}
    stats = header_stats('@%s' % OWN_HANDLE)
    videos, vsource = collect_videos(prev_yt.get('recent'))
    try:
        tab = video_tab('@%s' % OWN_HANDLE)
    except Exception as e:
        log('videos tab unavailable (%s) - keeping the previous list' % e)
        tab = prev_yt.get('videosTab') or []
    try:
        joined = joined_date() or prev_yt.get('joined')
    except Exception as e:
        log('joined date unavailable (%s)' % e)
        joined = prev_yt.get('joined')
    try:
        trends = [{'query': q, 'items': search_top(q)} for q in QUERIES]
        if not any(t['items'] for t in trends):
            raise ValueError('no trend results')
    except Exception as e:
        log('trends unavailable (%s) - keeping the previous ones' % e)
        trends = prev.get('trends') or []

    by_fmt = {}
    for v in videos:
        f = by_fmt.setdefault(v['format'], {'key': v['format'], 'n': 0, 'sum': 0, 'max': 0, 'likes': 0})
        f['n'] += 1
        f['sum'] += v['views']
        f['likes'] += v['likes']
        f['max'] = max(f['max'], v['views'])
    formats = []
    for f in by_fmt.values():
        f['avg'] = round(f['sum'] / f['n'], 1) if f['n'] else 0
        formats.append(f)
    formats.sort(key=lambda x: -x['avg'])

    by_hour = {}
    for v in videos:
        if len(v['published']) < 13:
            continue
        h = int(v['published'][11:13])
        e = by_hour.setdefault(h, {'hourUtc': h, 'n': 0, 'sum': 0})
        e['n'] += 1
        e['sum'] += v['views']
    hours = [{'hourUtc': h, 'n': e['n'], 'avg': round(e['sum'] / e['n'], 1)} for h, e in sorted(by_hour.items())]

    total_views = sum(v['views'] for v in videos)
    total_likes = sum(v['likes'] for v in videos)
    # YouTube ne renvoie le compteur de likes que pour une partie des vidéos :
    # l'engagement se calcule sur celles-là seulement, et le snapshot le dit.
    measured = [v for v in videos if v.get('likesKnown')]
    m_views = sum(v['views'] for v in measured)
    m_likes = sum(v['likes'] for v in measured)
    engagement = round(100 * m_likes / m_views, 2) if m_views else 0

    competitors = []
    for c in COMPETITORS:
        s = header_stats(c)
        competitors.append({
            'handle': c.lstrip('@'), 'name': c.lstrip('@'),
            'subscribers': s.get('subscribers_text', 'n/a'),
            'videos': s.get('videos_text', 'n/a'),
            'url': 'https://www.youtube.com/%s' % c, 'note': '',
        })

    snap = {
        'generatedAt': datetime.datetime.utcnow().replace(microsecond=0).isoformat() + 'Z',
        'timezoneNote': 'All times recorded by the source are UTC. Morocco local time = UTC+1.',
        'youtube': {
            'handle': OWN_HANDLE, 'channelId': CHANNEL_ID, 'name': 'Seerah Light',
            'url': 'https://www.youtube.com/@%s' % OWN_HANDLE,
            'subscribers': parse_count(stats.get('subscribers_text')),
            'subscribersText': stats.get('subscribers_text'),
            'videos': parse_count(stats.get('videos_text')),
            'videosText': stats.get('videos_text'),
            'joined': joined,
            'description': (prev.get('youtube') or {}).get('description', ''),
            'recent': videos, 'recentCount': len(videos),
            'recentViews': total_views, 'recentLikes': total_likes,
            'engagementRate': engagement,
            'likesMeasured': m_likes, 'likesMeasuredCount': len(measured),
            'viewsMeasured': m_views,
            'avgViews': round(total_views / len(videos), 1) if videos else 0,
            'formats': formats, 'hourPerf': hours, 'videosTab': tab,
            'source': {'tab': 'youtube.com public channel + videos tab + each watch page (views, likes, publish time)',
                       'rss': 'youtube.com channel page + public RSS feed',
                       'previous': 'youtube.com channel page (video list carried over: sources unavailable)'}[vsource],
            'method': 'public pages, no login',
        },
        'instagram': (prev.get('instagram') if (prev.get('instagram') or {}).get('handle') else DEFAULT_INSTAGRAM),
        'competitors': competitors,
        'trends': trends,
        'sources': [
            'https://www.youtube.com/@%s' % OWN_HANDLE,
            'https://www.youtube.com/feeds/videos.xml?channel_id=%s' % CHANNEL_ID,
            'https://www.instagram.com/lightseerah/',
        ],
    }
    return snap


def patch_index(snap):
    html = open(INDEX, encoding='utf-8').read()
    payload = json.dumps(snap, ensure_ascii=False)
    new, n = re.subn(r'window\.__SNAPSHOT__ = \{.*?\};</script>',
                     'window.__SNAPSHOT__ = ' + payload + ';</script>', html, count=1, flags=re.S)
    if not n:
        raise SystemExit('snapshot marker not found in index.html')
    open(INDEX, 'w', encoding='utf-8').write(new)
    return len(new)


def write_history(snap):
    os.makedirs(HIST_DIR, exist_ok=True)
    yt = snap['youtube']
    point = {
        'date': datetime.datetime.utcnow().strftime('%Y-%m-%d'),
        'collectedAt': snap['generatedAt'],
        'youtube': {'subscribers': yt['subscribers'], 'videos': yt['videos'],
                    'recentViews': yt['recentViews'], 'recentLikes': yt['recentLikes'],
                    'engagementRate': yt['engagementRate'], 'avgViews': yt['avgViews']},
        'instagram': {'followers': (snap.get('instagram') or {}).get('followers'),
                      'posts': (snap.get('instagram') or {}).get('posts')},
    }
    path = os.path.join(HIST_DIR, point['date'] + '.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(point, f, ensure_ascii=False, indent=1)
    files = sorted(f for f in os.listdir(HIST_DIR) if f.endswith('.json'))
    for old in files[:-90]:
        os.remove(os.path.join(HIST_DIR, old))
    return path, len(files)


def main():
    prev = read_current_snapshot()
    snap = build_snapshot(prev)
    size = patch_index(snap)
    path, count = write_history(snap)
    yt = snap['youtube']
    print('subscribers=%s videos=%s recentViews=%s likes=%s engagement=%s%% avgViews=%s' % (
        yt['subscribers'], yt['videos'], yt['recentViews'], yt['recentLikes'],
        yt['engagementRate'], yt['avgViews']))
    print('formats=%s' % json.dumps(yt['formats'], ensure_ascii=False))
    print('index.html=%d bytes history=%s (%d files)' % (size, os.path.basename(path), count))


if __name__ == '__main__':
    main()
