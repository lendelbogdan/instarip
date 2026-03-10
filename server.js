const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Instagram downloader endpoint
app.get('/api/download', async (req, res) => {
  const { url } = req.query;
  if (!url || !url.includes('instagram.com')) {
    return res.status(400).json({ error: 'Invalid Instagram URL' });
  }

  // Clean URL
  const cleanUrl = url.split('?')[0].replace(/\/$/, '');

  try {
    const result = await tryDownload(cleanUrl);
    if (result) {
      res.json({ success: true, ...result });
    } else {
      res.status(404).json({ error: 'Could not find video. Make sure the post is public.' });
    }
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error: ' + e.message });
  }
});

async function tryDownload(url) {
  // Method 1: yt-dlp style via unofficial Instagram oEmbed + scrape
  try {
    const r1 = await method1(url);
    if (r1) return r1;
  } catch (e) { console.log('Method 1 failed:', e.message); }

  // Method 2: instaloader-style public scrape
  try {
    const r2 = await method2(url);
    if (r2) return r2;
  } catch (e) { console.log('Method 2 failed:', e.message); }

  return null;
}

async function method1(url) {
  // Use Instagram's own embed endpoint to get video info
  const embedUrl = url.replace(/\/$/, '') + '/embed/';
  const fetch = (await import('node-fetch')).default;
  
  const res = await fetch(embedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'gzip, deflate, br',
    },
    timeout: 15000
  });

  if (!res.ok) return null;
  const html = await res.text();

  // Extract video URL from embed page
  const videoMatch = html.match(/"video_url":"([^"]+)"/);
  const thumbMatch = html.match(/"thumbnail_url":"([^"]+)"/);
  const authorMatch = html.match(/"owner":\{"username":"([^"]+)"/);

  if (!videoMatch) return null;

  const videoUrl = videoMatch[1].replace(/\\u0026/g, '&').replace(/\\/g, '');
  const thumb = thumbMatch ? thumbMatch[1].replace(/\\u0026/g, '&').replace(/\\/g, '') : null;
  const author = authorMatch ? authorMatch[1] : '';

  return {
    videoUrl,
    thumb,
    author,
    title: author ? `@${author}` : 'Instagram Video',
    type: getType(url)
  };
}

async function method2(url) {
  const fetch = (await import('node-fetch')).default;
  
  // Try /graphql endpoint
  const shortcode = extractShortcode(url);
  if (!shortcode) return null;

  const apiUrl = `https://www.instagram.com/api/v1/media/${shortcodeToMediaId(shortcode)}/info/`;
  
  const res = await fetch(apiUrl, {
    headers: {
      'User-Agent': 'Instagram 275.0.0.27.98 Android',
      'Accept': '*/*',
      'x-ig-app-id': '936619743392459',
    },
    timeout: 15000
  });

  if (!res.ok) return null;
  const data = await res.json();
  
  const item = data?.items?.[0];
  if (!item) return null;

  const videoUrl = item.video_versions?.[0]?.url || item.carousel_media?.[0]?.video_versions?.[0]?.url;
  const thumb = item.image_versions2?.candidates?.[0]?.url || item.carousel_media?.[0]?.image_versions2?.candidates?.[0]?.url;
  const author = item.user?.username || '';

  if (!videoUrl) return null;

  return {
    videoUrl,
    thumb,
    author,
    title: author ? `@${author}` : 'Instagram Video',
    type: getType(url)
  };
}

function extractShortcode(url) {
  const m = url.match(/\/(reel|p|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[2] : null;
}

function shortcodeToMediaId(shortcode) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let id = BigInt(0);
  for (const c of shortcode) {
    id = id * BigInt(64) + BigInt(alphabet.indexOf(c));
  }
  return id.toString();
}

function getType(url) {
  if (url.includes('/reel/')) return 'Reel';
  if (url.includes('/stories/')) return 'Story';
  return 'Post';
}

// Serve frontend for all other routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`InstaRip running on port ${PORT}`));
