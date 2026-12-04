(() => {
  const canvas = document.createElement('canvas');
  canvas.id = 'gl-particles';
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d');
  if (!context) return;
  document.body.prepend(canvas);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stars = Array.from({ length: 160 }, (_, index) => ({
    x: Math.random(),
    y: Math.random(),
    depth: Math.random(),
    phase: Math.random() * Math.PI * 2,
    color: ['#eff7ff', '#91caff', '#d0b6ff'][index % 3],
  }));
  let width = 0;
  let height = 0;
  let animation = 0;

  function paint(time) {
    context.clearRect(0, 0, width, height);
    const count = width < 650 ? 85 : stars.length;
    for (const star of stars.slice(0, count)) {
      const x = (star.x * width + time * (.002 + star.depth * .006)) % width;
      const y = (star.y * height + time * star.depth * .002) % height;
      const radius = .48 + star.depth * 1.18;
      context.globalAlpha = .32 + star.depth * .34 + Math.sin(time / 900 + star.phase) * .23;
      context.fillStyle = star.color;
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }
  }

  function frame(time) {
    paint(time);
    animation = requestAnimationFrame(frame);
  }

  function refresh() {
    cancelAnimationFrame(animation);
    if (document.hidden) return;
    if (reduced.matches) paint(0);
    else animation = requestAnimationFrame(frame);
  }

  function resize() {
    width = innerWidth;
    height = innerHeight;
    const scale = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    refresh();
  }

  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', refresh);
  reduced.addEventListener('change', refresh);
  resize();
})();

(()=>{'use strict';const reduced=matchMedia('(prefers-reduced-motion: reduce)');const seen=new WeakSet();function enhance(){document.querySelectorAll('.discovery-section').forEach(section=>{if(seen.has(section))return;seen.add(section);const track=section.querySelector('.discovery-track'),head=section.querySelector('.section-heading');if(!track||!head)return;const controls=document.createElement('div');controls.className='row-controls';for(const dir of [-1,1]){const b=document.createElement('button');b.type='button';b.textContent=dir<0?'‹':'›';b.setAttribute('aria-label',dir<0?'Previous games':'Next games');b.onclick=()=>track.scrollBy({left:dir*track.clientWidth*.85,behavior:reduced.matches?'instant':'smooth'});controls.append(b)}head.insertBefore(controls,head.querySelector('a'));const showControls=()=>{controls.hidden=track.scrollWidth<=track.clientWidth+4};new ResizeObserver(showControls).observe(track);showControls()});document.querySelectorAll('.hero-art').forEach(el=>{const img=el.querySelector('img');if(img)el.style.setProperty('--hero-bg',`url(${JSON.stringify(img.src)})`)});}let pending=false;new MutationObserver(()=>{if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;enhance()})}}).observe(document.body,{childList:true,subtree:true});enhance();try{if(!reduced.matches&&!sessionStorage.getItem('glIntro14')){sessionStorage.setItem('glIntro14','1');const el=document.createElement('div');el.className='gl-intro';el.setAttribute('aria-hidden','true');const logo=document.querySelector('.launch-brand img');if(logo)el.append(logo.cloneNode());document.body.append(el);setTimeout(()=>el.remove(),1200)}}catch{} })();

// Reveal sections as they first come into view.
(() => {
  if (!("IntersectionObserver" in window) || !("animate" in Element.prototype)) return;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const watched = new WeakSet();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      if (reducedMotion.matches || entry.boundingClientRect.top < 40) continue;
      entry.target.animate([
        { opacity: .68, translate: "0 16px" },
        { opacity: 1, translate: "0 0" }
      ], { duration: 420, easing: "cubic-bezier(.22,.72,.25,1)" });
    }
  }, { threshold: 0, rootMargin: "0px 0px -30px 0px" });

  function observeSections(root) {
    for (const section of root.querySelectorAll(".release-radar, .discovery-section, .games-section, .content-panel, .content-page > section")) {
      if (watched.has(section)) continue;
      watched.add(section);
      observer.observe(section);
    }
  }

  observeSections(document);
  const discovery = document.getElementById("discoveryRows");
  if (discovery) {
    new MutationObserver(() => observeSections(discovery)).observe(discovery, { childList: true });
  }
})();

// Follow the pointer on one card at a time.
(() => {
  const motionAllowed = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const cardSelector = ".game-card, .discovery-card, .radar-card";
  let activeCard;
  let target;
  let frame = 0;

  function clearCard() {
    if (!activeCard) return;
    activeCard.removeAttribute("data-pointer-glow");
    activeCard = undefined;
  }

  function updateCard() {
    frame = 0;
    if (!motionAllowed.matches || !target?.card.isConnected) {
      clearCard();
      return;
    }
    const { card, x, y } = target;
    if (activeCard !== card) clearCard();
    const rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const horizontal = Math.min(1, Math.max(0, (x - rect.left) / rect.width));
    const vertical = Math.min(1, Math.max(0, (y - rect.top) / rect.height));
    card.style.setProperty("--card-light-x", `${horizontal * 100}%`);
    card.style.setProperty("--card-light-y", `${vertical * 100}%`);
    card.style.setProperty("--card-tilt-x", `${(0.5 - vertical) * 7}deg`);
    card.style.setProperty("--card-tilt-y", `${(horizontal - 0.5) * 7}deg`);
    card.setAttribute("data-pointer-glow", "");
    activeCard = card;
  }

  document.addEventListener("pointermove", event => {
    if (!motionAllowed.matches || event.pointerType === "touch") return;
    const card = event.target.closest(cardSelector);
    target = card ? { card, x: event.clientX, y: event.clientY } : undefined;
    if (!frame && (target || activeCard)) frame = requestAnimationFrame(updateCard);
  }, { passive: true });

  document.addEventListener("pointerout", event => {
    const card = event.target.closest(cardSelector);
    if (card && card === target?.card && !card.contains(event.relatedTarget)) {
      target = undefined;
      clearCard();
    }
  });
  motionAllowed.addEventListener("change", () => {
    if (!motionAllowed.matches) {
      target = undefined;
      clearCard();
    }
  });
})();
