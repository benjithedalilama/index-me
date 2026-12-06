/* Visitor counts (PostHog project "benimadali.com", 795073). Cookieless: no cookies or local storage, no
   recordings, no autocapture, IPs anonymised. Sends only from the live site; set localStorage.phTest = 1 to
   send from a local copy.
   Events: $pageview, node_opened {node, label}, link_clicked {url, host, node}. */
(function () {
  var live = /^(www\.)?benimadali\.com$/.test(location.hostname);
  var test = false;
  try { test = !!localStorage.phTest; } catch (e) {}
  if (!live && !test) { window.track = function () {}; return; }

  !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);

  posthog.init("phc_sjgBAsasXvebKiJphTXvkeMtJjFDA3pUJbiqreec8Fo2", {
    api_host: "https://us.i.posthog.com", cookieless_mode: "always", persistence: "memory",
    autocapture: false, capture_pageview: true, capture_pageleave: false, disable_session_recording: true,
    disable_surveys: true, advanced_disable_feature_flags: true, capture_heatmaps: false, capture_dead_clicks: false
  });
  window.track = function (ev, props) { try { posthog.capture(ev, props); } catch (e) {} };

  // Links people follow off the site (Ben's List, Substack, Sibi, the projects).
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.host === location.host || !/^https?:/.test(a.protocol)) return;
    var node = a.closest("[data-node]") || document.querySelector("#web-panel");
    var id = node && (node.dataset.node || (location.hash || "").slice(1));
    window.track("link_clicked", { url: a.href, host: a.hostname, node: id || null });
  }, true);
})();
