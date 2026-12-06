(() => {
  const mainCss = document.getElementById('main-css');
  if (mainCss) {
    const activate = () => { if (mainCss.media !== 'all') mainCss.media = 'all'; };
    if (mainCss.sheet) {
      activate();
    } else {
      mainCss.addEventListener('load', activate, { once: true });
      mainCss.addEventListener('error', activate, { once: true });
    }
  }
})();

const scrollProgress = document.querySelector('.scroll-progress');
let ticking = false;

// Auto-update the footer copyright year.
const copyrightYear = document.getElementById('copyright-year');
if (copyrightYear) {
  copyrightYear.textContent = new Date().getFullYear();
}

if (scrollProgress) {
  window.addEventListener('scroll', () => {
    if (!ticking) {
      requestAnimationFrame(() => {
        const scrollTop = window.scrollY;
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        scrollProgress.style.height = ((scrollTop / docHeight) * 100) + '%';
        ticking = false;
      });
      ticking = true;
    }
  }, { passive: true });
}

const twLocation = document.getElementById('tw-location');
const twCoords = document.getElementById('tw-coords');
const twTagline = document.getElementById('tw-tagline');

const isDesktop = window.innerWidth >= 768;

if (twLocation && twCoords && twTagline) {
  const twSequence = [
    { el: twLocation, text: '[ LOCATION ]' },
    { el: twCoords, text: "42° 23′ 58″ N, 18° 49′ 8″ E" },
    { el: twTagline, text: isDesktop ? '// UNMAPPED' : 'UNMAPPED' },
  ];

  let cancelled = false;

  function runTypewriter() {
    let partIndex = 0;
    let charIndex = 0;

    function setCursorActive(el, active) {
      const line = el.parentElement;
      if (!line) return;
      const cursor = line.querySelector('.cursor');
      if (!cursor) return;
      cursor.classList.toggle('is-active', active);
    }

    function typeNext() {
      if (cancelled || partIndex >= twSequence.length) return;
      const part = twSequence[partIndex];
      if (charIndex < part.text.length) {
        if (charIndex === 0) {
          if (partIndex > 0) setCursorActive(twSequence[partIndex - 1].el, false);
          setCursorActive(part.el, true);
        }
        part.el.textContent += part.text.charAt(charIndex);
        charIndex++;
        setTimeout(typeNext, 50);
      } else {
        partIndex++;
        charIndex = 0;
        setTimeout(typeNext, 120);
      }
    }
    if (!isDesktop) setCursorActive(twSequence[0].el, true);
    typeNext();
  }

  setTimeout(runTypewriter, 800);
}

const routeCards = document.querySelectorAll('.route-card');

if (routeCards.length) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.3 });

  routeCards.forEach(card => observer.observe(card));
}
/// Backend API interaction for contact form
const contactForm = document.querySelector('.contact-form');
const contactStatus = document.querySelector('.contact-status');

function updateStatus(message, isError = false) {
  if (!contactStatus) return;
  contactStatus.textContent = message;
  contactStatus.classList.toggle('error', isError);
}

async function parseJsonResponse(response) {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
// Contact form submission
if (contactForm) {
  contactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
// Sanitize input values
    const formData = new FormData(contactForm);
    const payload = {
      name: formData.get('name')?.toString() || '',
      email: formData.get('email')?.toString() || '',
      level: formData.get('level')?.toString() || '',
      format: formData.get('format')?.toString() || '',
      delivery: formData.get('delivery')?.toString() || '',
      message: formData.get('message')?.toString() || '',
    };

    updateStatus('Sending...');

    try {
      const apiUrl = contactForm.dataset.apiUrl || contactForm.action || '/api/contact';
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const result = await parseJsonResponse(response);

      if (!response.ok) {
        const message = result?.error || result?.message || `Request failed with status ${response.status}`;
        throw new Error(message);
      }

      updateStatus('Thanks - we have your request and a confirmation email is on its way.');
      contactForm.reset();
    } catch (error) {
      console.error('Contact form submit failed:', error);
      updateStatus('Sorry, we could not send your message. Please try again later.', true);
    }
  });
}

// Wire section CTA buttons to pre-select form options before scrolling to contact.
const formatSelect = document.getElementById('format');
const deliverySelect = document.getElementById('delivery-mode');

const DURATION_OPTIONS = {
  'it-3day': '3 day',
  'it-5day': '5 day',
  'it-7day': '7 day',
};

document.addEventListener('click', (e) => {
  const cta = e.target.closest('a[data-delivery], a[data-reactive-format]');
  if (!cta) return;

  if (formatSelect && cta.dataset.reactiveFormat !== undefined) {
    const source = document.querySelector('.bespoke-duration-btn.is-selected');
    const duration = source && DURATION_OPTIONS[source.dataset.id];
    if (duration) formatSelect.value = duration;
  }

  if (formatSelect && cta.dataset.format) {
    formatSelect.value = cta.dataset.format;
  }

  if (deliverySelect && cta.dataset.delivery) {
    deliverySelect.value = cta.dataset.delivery;
  }
});

// Music toggle
const musicToggle = document.getElementById('music-toggle');
const musicSources = [
  '/audio',
  'https://github.com/IllyrianCycling/website/releases/download/audio-v1/Between.the.Pines.mp3',
];

if (musicToggle) {
  let track = null;
  let currentSource = 0;
  let fallbackInProgress = false;

  function logMusicError(context, err) {
    const code = track && track.error ? ` (media error code ${track.error.code})` : '';
    console.error(`Music ${context} failed:${code}`, err || '');
  }

  function setSource() {
    if (!track) {
      track = new Audio();
      track.loop = true;
      track.preload = 'none';
      track.addEventListener('error', () => {
        logMusicError('source load');
        tryNextSource();
      });
    }
    track.src = musicSources[currentSource];
  }

  function markOn() {
    musicToggle.setAttribute('aria-pressed', 'true');
    musicToggle.classList.add('is-on');
  }

  function markOff() {
    musicToggle.setAttribute('aria-pressed', 'false');
    musicToggle.classList.remove('is-on');
  }

  function tryNextSource() {
    if (fallbackInProgress || currentSource >= musicSources.length - 1) return;
    fallbackInProgress = true;
    currentSource += 1;
    setSource();
    track.play().then(() => {
      fallbackInProgress = false;
      markOn();
    }).catch((err) => {
      fallbackInProgress = false;
      logMusicError('fallback playback', err);
      markOff();
    });
  }

  musicToggle.addEventListener('click', () => {
    if (!track) {
      setSource();
    }

    if (track.paused) {
      track.play().then(markOn).catch((err) => {
        logMusicError('playback', err);
        tryNextSource();
      });
    } else {
      track.pause();
      markOff();
    }
  });
}

const bgVideo = document.querySelector('.bg-video');

if (bgVideo && bgVideo.paused) {
  bgVideo.play().catch(() => {
    const resyncVideo = () => bgVideo.play().catch(() => {});
    ['click', 'keydown', 'touchstart', 'scroll'].forEach((evt) => {
      window.addEventListener(evt, resyncVideo, { once: true, passive: true });
    });
  });
}
