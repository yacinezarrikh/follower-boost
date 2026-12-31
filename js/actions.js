/* Follower Boost AI — Actions du jour.
   Transforme l'analyse en liste d'actions concrètes pour aujourd'hui.
   Aucune action n'est exécutée : ce module ne fait que produire des instructions.
   Utilisable dans la page (window.FBActions) et sous Node (module.exports). */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.FBActions = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  function num(n) { return Math.round(Number(n) || 0); }
  function pct(x) { return (Math.round(Number(x) * 10) / 10).toFixed(1); }
  function fmtKeyOf(title) {
    var s = String(title || '');
    if (s.indexOf('جلسة ذكر') >= 0) return 'dhikr';
    if (s.indexOf('الاستعداد لرمضان') >= 0) return 'ramadan';
    if (s.indexOf('مقتطف') >= 0) return 'clip';
    if (/^Imam /.test(s)) return 'scholars';
    if (s.indexOf('Seerah Light') >= 0 && /[\u0660-\u0669]/.test(s)) return 'seerah_ar';
    if (s.indexOf('Seerah Light') >= 0) return 'seerah_en';
    return 'other';
  }
  var LABEL = {
    dhikr: { fr: 'Dhikr', ar: 'ذكر' },
    clip: { fr: 'Extrait', ar: 'مقتطف' },
    seerah_ar: { fr: 'Sîra arabe', ar: 'السيرة العربية' },
    seerah_en: { fr: 'Sîra anglaise', ar: 'السيرة الإنجليزية' },
    ramadan: { fr: 'Ramadan', ar: 'رمضان' },
    scholars: { fr: 'Savants', ar: 'العلماء' },
    other: { fr: 'Autre', ar: 'أخرى' }
  };
  function label(k) { return LABEL[k] || LABEL.other; }

  // Séries que Yacine a mises en pause lui-même. Aucune action ne lui dit de
  // publier, déplacer ou retitrer ces formats tant que la pause court ; une
  // recommandation peut rester, mais elle attend son accord.
  var PAUSES = {
    scholars: {
      until: '2027-01-05',
      note: { fr: '« Savants » est en pause de ton fait jusqu\u2019au 5 janvier : aucune consigne sur ce format avant cette date.',
              ar: '«العلماء» موقوف بقرارك حتى 5 يناير: لا توجيهات على هذا الشكل قبل ذلك.' }
    }
  };

  function pauseFor(key, date) {
    var p = PAUSES[key];
    if (!p) return null;
    if (p.until && date > p.until) return null;
    return p;
  }

  function hourLabel(h) {
    var hh = String(h).padStart(2, '0');
    var local = (h + 1) % 24;
    return hh + ':00 UTC (' + String(local).padStart(2, '0') + ':00 Maroc)';
  }

  /* ---------- agrégats ---------- */
  function stats(snapshot) {
    var yt = (snapshot && snapshot.youtube) || {};
    var recent = yt.recent || [];
    var formats = yt.formats || [];
    var hours = (yt.hourPerf || []).map(function (e) { return { hour: (e.hourUtc != null ? e.hourUtc : e.hour), avg: e.avg, n: e.n }; });
    var total = recent.reduce(function (a, v) { return a + (v.views || 0); }, 0);
    var n = recent.length || 1;
    var byFmt = {};
    recent.forEach(function (v) {
      var k = v.format || fmtKeyOf(v.title);
      byFmt[k] = byFmt[k] || { n: 0, views: 0, top: null };
      byFmt[k].n++;
      byFmt[k].views += v.views || 0;
      if (!byFmt[k].top || (v.views || 0) > (byFmt[k].top.views || 0)) byFmt[k].top = v;
    });
    Object.keys(byFmt).forEach(function (k) { byFmt[k].avg = byFmt[k].views / byFmt[k].n; });
    var sortedFmt = Object.keys(byFmt).map(function (k) {
      return { key: k, n: byFmt[k].n, avg: byFmt[k].avg, top: byFmt[k].top };
    }).sort(function (a, b) { return b.avg - a.avg; });
    var sortedHours = hours.slice().sort(function (a, b) { return b.avg - a.avg; });
    return {
      yt: yt, recent: recent, formats: sortedFmt, hours: sortedHours,
      channelAvg: total / n, subscribers: yt.subscribers || 0, videos: yt.videos || 0
    };
  }

  function latestEpisodeNumber(recent) {
    var max = 0;
    (recent || []).forEach(function (v) {
      var t = v.title || '';
      var m = t.match(/[\u0660-\u0669]+/g);
      if (m) {
        m.forEach(function (chunk) {
          var n = parseInt(chunk.replace(/[\u0660-\u0669]/g, function (d) {
            return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d));
          }), 10);
          if (n > max && n < 200) max = n;
        });
      }
      var e = t.match(/Ep\.?\s*(\d{1,3})/i);
      if (e) { var k = parseInt(e[1], 10); if (k > max && k < 200) max = k; }
    });
    return max;
  }

  /* ---------- règles ---------- */
  function ruleDoubleDown(st, date) {
    var top = st.formats[0];
    if (!top) return null;
    var ratio = st.channelAvg > 0 ? top.avg / st.channelAvg : 1;
    if (top.n < 2) {
      return {
        id: 'double-down', score: 20, platform: 'youtube', kind: 'publish', insufficient: true,
        title: { fr: 'Pas assez de données sur le format « ' + label(top.key).fr + ' » (' + top.n + ' vidéo) pour trancher.',
                 ar: 'لا توجد بيانات كافية عن شكل « ' + label(top.key).ar + ' » (' + top.n + ' فيديو) للحكم.' },
        body: { fr: 'Publier une deuxième vidéo dans ce format avant d\u2019en tirer une règle.', ar: 'انشر فيديو ثانياً بهذا الشكل قبل استخلاص قاعدة.' },
        why: { fr: 'Une seule vidéo ne fait pas une tendance.', ar: 'فيديو واحد لا يصنع اتجاهاً.' },
        evidence: 'n=' + top.n
      };
    }
    var slot = st.hours[0] ? st.hours[0].hour : 9;
    var ep = latestEpisodeNumber(st.recent);
    var isAr = top.key === 'seerah_ar' || top.key === 'clip';
    var title = isAr
      ? { fr: 'Extrait de l\u2019épisode ' + (ep || 'suivant') + ' — même structure que « ' + (top.top ? top.top.title : '') + ' »',
          ar: 'مقتطف من الحلقة ' + (ep || 'القادمة') + ' — بنفس بنية « ' + (top.top ? top.top.title : '') + ' »' }
      : { fr: 'Nouvelle vidéo « ' + label(top.key).fr + ' » — même angle que la meilleure (' + num(top.top ? top.top.views : 0) + ' vues)',
          ar: 'فيديو جديد « ' + label(top.key).ar + ' » — بنفس زاوية الأفضل (' + num(top.top ? top.top.views : 0) + ' مشاهدة)' };
    return {
      id: 'double-down', score: 40 + Math.min(40, ratio * 20), platform: 'youtube', kind: 'publish',
      format: top.key, time: slot,
      title: title,
      body: {
        fr: 'Publier aujourd\u2019hui à ' + hourLabel(slot) + ' un contenu « ' + label(top.key).fr + ' », avec le texte à l\u2019écran dès la première seconde et le lien de l\u2019épisode complet en fin de vidéo.',
        ar: 'انشر اليوم على ' + hourLabel(slot) + ' محتوى « ' + label(top.key).ar + ' »، والنص على الشاشة من الثانية الأولى، ورابط الحلقة الكاملة في آخر الفيديو.'
      },
      why: {
        fr: 'Ce format fait ' + num(top.avg) + ' vues en moyenne contre ' + num(st.channelAvg) + ' pour la chaîne, sur ' + top.n + ' vidéos.',
        ar: 'هذا الشكل يحقق ' + num(top.avg) + ' مشاهدة في المتوسط مقابل ' + num(st.channelAvg) + ' للقناة، على ' + top.n + ' فيديوهات.'
      },
      evidence: 'format=' + top.key + ' avg=' + num(top.avg) + ' channelAvg=' + num(st.channelAvg)
    };
  }

  // Déplacer un format n'a de sens que si le créneau visé est libre : le créneau
  // Dhikr (06:00 UTC) et le créneau Sîra anglaise (04:00 UTC) sont pris, on ne
  // propose pas d'y poser un autre format.
  function ruleMoveSlot(st) {
    var vids = (st.recent || []).filter(function (v) { return v.published && String(v.published).length >= 13; });
    if (!vids.length) return null;
    function hourOf(v) { return +String(v.published).slice(11, 13); }
    function fmtOf(v) { return v.format || fmtKeyOf(v.title); }
    var occ = {};
    vids.forEach(function (v) { var h = hourOf(v); (occ[h] = occ[h] || {})[fmtOf(v)] = true; });

    var cands = st.formats.filter(function (f) { return f.n >= 2; });
    if (!cands.length) return null;
    var weakest = cands[cands.length - 1];
    var own = {};
    vids.forEach(function (v) { if (fmtOf(v) === weakest.key) own[hourOf(v)] = true; });
    var ownHours = Object.keys(own).map(Number);
    if (!ownHours.length) return null;

    var target = null;
    (st.hours || []).forEach(function (h) {
      if (ownHours.indexOf(h.hour) >= 0) return;
      var others = Object.keys(occ[h.hour] || {}).filter(function (k) { return k !== weakest.key; });
      if (others.length) return;               // créneau déjà pris par un autre format
      if (!target || h.avg > target.avg) target = h;
    });
    if (!target) return null;                   // aucun créneau libre : on ne propose rien
    if (target.avg <= weakest.avg * 1.5) return null;

    var from = ownHours[0];
    var taken = Object.keys(occ[target.hour] || {}).join(',') || 'libre';
    return {
      id: 'move-slot', score: 30 + Math.min(30, (target.avg - weakest.avg) / 4), platform: 'youtube', kind: 'schedule',
      format: weakest.key, time: target.hour,
      title: {
        fr: 'Déplacer « ' + label(weakest.key).fr + ' » de ' + hourLabel(from) + ' à ' + hourLabel(target.hour),
        ar: 'انقل « ' + label(weakest.key).ar + ' » من ' + hourLabel(from) + ' إلى ' + hourLabel(target.hour)
      },
      body: {
        fr: 'Garder le même contenu, changer seulement l\u2019heure d\u2019aujourd\u2019hui, et comparer demain. Le créneau visé est libre : ' + taken + '.',
        ar: 'نفس المحتوى، غيّر فقط ساعة النشر اليوم، وقارن غداً. الوقت المستهدف حر: ' + taken + '.'
      },
      why: {
        fr: 'Ce format fait ' + num(weakest.avg) + ' vues de moyenne à ' + hourLabel(from) + ' ; le créneau ' + hourLabel(target.hour) + ' fait ' + num(target.avg) + ' vues et n\u2019est occupé par aucun autre format.',
        ar: 'هذا الشكل يحقق ' + num(weakest.avg) + ' مشاهدة في المتوسط على ' + hourLabel(from) + '؛ والوقت ' + hourLabel(target.hour) + ' يحقق ' + num(target.avg) + ' مشاهدة وغير مشغول بأي شكل آخر.'
      },
      evidence: 'format=' + weakest.key + ' fromHour=' + from + ' avg=' + num(weakest.avg) + ' targetHour=' + target.hour + ' targetAvg=' + num(target.avg) + ' targetOccupancy=' + taken
    };
  }

  function ruleStop(st) {
    var dead = st.formats.filter(function (f) { return f.n >= 2 && f.avg <= 1; });
    if (!dead.length) return null;
    var f = dead[0];
    return {
      id: 'stop-dead', score: 35, platform: 'youtube', kind: 'stop', format: f.key,
      title: {
        fr: 'Suspendre « ' + label(f.key).fr + ' » pendant une semaine',
        ar: 'أوقف « ' + label(f.key).ar + ' » لمدة أسبوع'
      },
      body: {
        fr: 'Ne pas produire ce format aujourd\u2019hui ; le temps libéré va au format qui marche.',
        ar: 'لا تنتج هذا الشكل اليوم؛ الوقت المحرر يذهب للشكل الناجح.'
      },
      why: {
        fr: f.n + ' vidéos de ce format totalisent ' + num(f.avg) + ' vues en moyenne. Ce n\u2019est pas un problème de qualité mais de demande.',
        ar: f.n + ' فيديوهات من هذا الشكل بمعدل ' + num(f.avg) + ' مشاهدة. المشكلة ليست الجودة بل الطلب.'
      },
      evidence: 'format=' + f.key + ' avg=' + num(f.avg) + ' n=' + f.n
    };
  }

  function ruleInstagramConversion(snapshot) {
    var ig = (snapshot && snapshot.instagram) || {};
    if (!ig.handle) return null;
    if ((ig.followers || 0) > 0) {
      return {
        id: 'ig-cta', score: 25, platform: 'instagram', kind: 'publish',
        title: { fr: 'Un reel aujourd\u2019hui avec l\u2019appel à suivre à l\u2019écran', ar: 'ريل اليوم مع طلب المتابعة على الشاشة' },
        body: { fr: 'Dernière seconde : « Suivez pour l\u2019épisode suivant ».', ar: 'الثانية الأخيرة: «تابع للحلقة القادمة».' },
        why: { fr: 'Le compte a ' + num(ig.followers) + ' abonnés pour ' + num(ig.posts) + ' publications.', ar: 'الحساب لديه ' + num(ig.followers) + ' متابعاً مقابل ' + num(ig.posts) + ' منشوراً.' },
        evidence: 'ig followers=' + num(ig.followers)
      };
    }
    return {
      id: 'ig-cta', score: 70, platform: 'instagram', kind: 'publish',
      title: {
        fr: 'Un reel de l\u2019extrait du jour, avec l\u2019appel à suivre à l\u2019écran (2 s)',
        ar: 'ريل من مقتطف اليوم، مع طلب المتابعة على الشاشة (ثانيتان)'
      },
      body: {
        fr: 'Réutiliser l\u2019extrait publié sur YouTube, ajouter une dernière image « تابع للحلقة القادمة » et publier à 18:00 Maroc.',
        ar: 'أعد استخدام المقتطف المنشور على يوتيوب، أضف صورة أخيرة «تابع للحلقة القادمة» وانشر على 18:00 بتوقيت المغرب.'
      },
      why: {
        fr: num(ig.posts) + ' publications et ' + num(ig.followers) + ' abonné : le contenu circule, la conversion n\u2019a jamais été demandée.',
        ar: num(ig.posts) + ' منشوراً و' + num(ig.followers) + ' متابعاً: المحتوى ينتشر، لكن التحويل لم يُطلب قط.'
      },
      evidence: 'ig followers=' + num(ig.followers) + ' posts=' + num(ig.posts)
    };
  }

  function ruleCompetitor(snapshot, date) {
    var trends = (snapshot && snapshot.trends) || [];
    var best = null;
    trends.forEach(function (t) {
      (t.items || []).forEach(function (v) {
        var m = String(v.views || '').replace(/[^0-9]/g, '');
        var views = parseInt(m || '0', 10);
        if (!best || views > best.views) best = { views: views, title: v.title, channel: v.channel, query: t.query };
      });
    });
    if (!best || best.views < 1000000) return null;
    return {
      id: 'competitor-gap', score: 45, platform: 'youtube', kind: 'format',
      title: {
        fr: 'Reprendre le format qui explose chez « ' + (best.channel || 'un concurrent') + ' » (' + Math.round(best.views / 1e6 * 10) / 10 + 'M vues)',
        ar: 'أعد إنتاج الشكل الذي ينجح عند « ' + (best.channel || 'منافس') + ' » (' + (Math.round(best.views / 1e6 * 10) / 10) + ' مليون مشاهدة)'
      },
      body: {
        fr: 'Une vidéo de 60 s, une seule scène historique, une phrase par plan, le texte incrusté. Même sujet que l\u2019épisode du jour, monté dans ce style.',
        ar: 'فيديو 60 ثانية، مشهد تاريخي واحد، جملة لكل لقطة، النص مدمج. نفس موضوع حلقة اليوم، بنفس هذا الأسلوب.'
      },
      why: {
        fr: 'La vidéo la plus vue de la niche sur « ' + (best.query || '') + ' » : « ' + String(best.title).slice(0, 60) + '… ».',
        ar: 'أكثر فيديو مشاهدة في المجال على « ' + (best.query || '') + ' »: « ' + String(best.title).slice(0, 60) + '… ».'
      },
      evidence: 'topTrendViews=' + best.views
    };
  }

  // Une vidéo de deux heures n'a pas eu la chance d'être vue : son nombre de
  // vues ne dit rien de son titre. Il faut trois jours pleins, et la comparaison
  // se fait avec la moyenne du même format, pas avec le total de la chaîne.
  var RETITLE_MIN_DAYS = 3;
  var retitleSkips = { young: 0, noDate: 0, paused: 0 };

  function ruleRetitle(st, date) {
    var recent = st.recent || [];
    retitleSkips = { young: 0, noDate: 0, paused: 0 };
    if (recent.length < 3) return null;
    var now = Date.now();
    var avgByFormat = {};
    (st.formats || []).forEach(function (f) { avgByFormat[f.key] = f.avg; });
    var usable = [];
    recent.forEach(function (v) {
      var key = v.format || fmtKeyOf(v.title);
      var p = pauseFor(key, date);
      if (p && p.until) { retitleSkips.paused++; return; }
      var t = v.published ? Date.parse(v.published) : NaN;
      if (isNaN(t)) { retitleSkips.noDate++; return; }
      var days = (now - t) / 86400000;
      if (days < RETITLE_MIN_DAYS) { retitleSkips.young++; return; }
      usable.push({ v: v, key: key, days: days });
    });
    if (usable.length < 3) return null;
    var worst = null;
    usable.forEach(function (u) {
      var avg = avgByFormat[u.key] || 0;
      if (!avg) return;
      var ratio = (u.v.views || 0) / avg;
      if (!worst || ratio < worst.ratio) worst = { u: u, ratio: ratio, avg: avg };
    });
    if (!worst || worst.ratio >= 0.8) return null;   // pas assez faible pour justifier un nouveau titre
    var w = worst.u.v;
    return {
      id: 'retitle', score: 30, platform: 'youtube', kind: 'retitle', format: worst.u.key,
      title: {
        fr: 'Réécrire le titre d\u2019une vidéo faible et la republier en épingle de chaîne',
        ar: 'أعد كتابة عنوان فيديو ضعيف وثبّته في أعلى القناة'
      },
      body: {
        fr: 'Titre actuel : « ' + String(w.title).slice(0, 80) + ' ». Nouveau titre : la question que le spectateur se pose, sans numéro d\u2019épisode.',
        ar: 'العنوان الحالي: « ' + String(w.title).slice(0, 80) + ' ». العنوان الجديد: السؤال الذي يطرحه المشاهد، بلا رقم حلقة.'
      },
      why: {
        fr: 'Cette vidéo fait ' + num(w.views) + ' vues après ' + Math.floor(worst.u.days) + ' jours, contre ' + num(worst.avg) + ' de moyenne pour le format « ' + label(worst.u.key).fr + ' » : le clic est le goulot.',
        ar: 'هذا الفيديو يحقق ' + num(w.views) + ' مشاهدة بعد ' + Math.floor(worst.u.days) + ' يوماً، مقابل ' + num(worst.avg) + ' في المتوسط لشكل « ' + label(worst.u.key).ar + ' »: النقر هو العائق.'
      },
      evidence: 'worstVideo=' + w.id + ' views=' + num(w.views) + ' formatAvg=' + num(worst.avg) + ' days=' + Math.floor(worst.u.days)
    };
  }

  /* ---------- sélection ---------- */
  function build(input) {
    input = input || {};
    var snapshot = input.snapshot || {};
    var date = input.date || new Date().toISOString().slice(0, 10);
    var st = stats(snapshot);
    var candidates = [
      ruleDoubleDown(st, date),
      ruleInstagramConversion(snapshot),
      ruleCompetitor(snapshot, date),
      ruleStop(st),
      ruleMoveSlot(st),
      ruleRetitle(st, date)
    ].filter(Boolean);

    candidates.sort(function (a, b) { return b.score - a.score; });

    // une série en pause (datée) ne reçoit aucune consigne
    var pausedHits = 0;
    candidates = candidates.filter(function (c) {
      var p = c.format ? pauseFor(c.format, c.platform === 'youtube' ? date : date) : null;
      if (p && p.until) { pausedHits++; return false; }
      return true;
    });

    // une série arrêtée par lui : la recommandation reste, mais elle attend son accord
    candidates.forEach(function (c) {
      var p = c.format ? pauseFor(c.format, date) : null;
      if (p && p.goAhead) { c.needsGoAhead = true; c.goAhead = p.note; }
    });

    // une même cible ne reçoit pas deux consignes contradictoires
    var stopped = {};
    candidates.forEach(function (c) { if (c.kind === 'stop' && c.format) stopped[c.format] = true; });
    candidates = candidates.filter(function (c) {
      if (c.kind === 'schedule' && c.format && stopped[c.format]) return false;
      return true;
    });

    // rotation quotidienne : le premier jour on garde l'ordre d'impact,
    // les jours suivants on décale les rangs secondaires pour que la liste change.
    var dayIndex = Math.floor(Date.parse(date + 'T00:00:00Z') / 86400000) || 0;
    if (candidates.length > 2) {
      var head = candidates.slice(0, 2);
      var tail = candidates.slice(2);
      var shift = dayIndex % tail.length;
      tail = tail.slice(shift).concat(tail.slice(0, shift));
      candidates = head.concat(tail);
    }

    var picked = candidates.slice(0, 5);
    picked.forEach(function (it, i) { it.rank = i + 1; });

    var notes = [];
    if (!st.recent.length) {
      notes.push({
        fr: 'Aucune donnée récente : la liste ne peut pas être établie aujourd\u2019hui.',
        ar: 'لا توجد بيانات حديثة: لا يمكن بناء القائمة اليوم.'
      });
    }
    if (retitleSkips.young) {
      notes.push({
        fr: retitleSkips.young + ' vidéo(s) de moins de ' + RETITLE_MIN_DAYS + ' jours écartée(s) du changement de titre : trop récentes pour que le nombre de vues dise quelque chose du titre.',
        ar: 'تم استثناء ' + retitleSkips.young + ' فيديو أقل من ' + RETITLE_MIN_DAYS + ' أيام من تغيير العنوان: أحدث من أن يقول عدد المشاهدات شيئاً عن العنوان.'
      });
    }
    if (pausedHits) {
      notes.push({
        fr: '« Savants » est en pause de son fait jusqu\u2019au 5 janvier : aucune consigne ne porte sur ce format avant cette date.',
        ar: '«العلماء» موقوف بقراره حتى 5 يناير: لا توجيهات على هذا الشكل قبل ذلك.'
      });
    }
    var insufficient = picked.filter(function (p) { return p.insufficient; });
    if (insufficient.length) {
      notes.push({
        fr: insufficient.length + ' action(s) signalée(s) comme non concluante(s) faute de données suffisantes.',
        ar: insufficient.length + ' إجراءً موسوماً بغير حاسم لنقص البيانات.'
      });
    }

    return {
      date: date,
      generatedAt: new Date().toISOString(),
      snapshotAt: snapshot.generatedAt || null,
      platform: { youtube: st.yt.handle || null, instagram: (snapshot.instagram || {}).handle || null },
      metrics: {
        subscribers: st.subscribers, videos: st.videos,
        channelAvgViews: Math.round(st.channelAvg),
        bestFormat: st.formats[0] ? st.formats[0].key : null,
        bestHourUtc: st.hours[0] ? st.hours[0].hour : null
      },
      items: picked,
      notes: notes
    };
  }

  /* ---------- version texte, lisible par un agent ---------- */
  function toText(list, lang) {
    var L = lang === 'ar' ? 'ar' : 'fr';
    var out = [];
    out.push('ACTIONS DU JOUR — ' + list.date + (list.snapshotAt ? ' (données du ' + list.snapshotAt + ')' : ''));
    out.push('YouTube @' + (list.platform.youtube || '-') + ' · Instagram @' + (list.platform.instagram || '-'));
    out.push('Métriques : ' + list.metrics.subscribers + ' abonnés · ' + list.metrics.videos + ' vidéos · ' + list.metrics.channelAvgViews + ' vues/vidéo · meilleur format ' + (list.metrics.bestFormat || '-') + ' · meilleure heure ' + (list.metrics.bestHourUtc != null ? list.metrics.bestHourUtc + ':00 UTC' : '-'));
    out.push('');
    list.items.forEach(function (it) {
      out.push(it.rank + '. [' + it.platform + ' / ' + it.kind + '] ' + (it.title[L] || it.title.fr));
      out.push('   → ' + (it.body[L] || it.body.fr));
      out.push('   pourquoi : ' + (it.why[L] || it.why.fr));
      out.push('   preuve : ' + it.evidence);
      if (it.needsGoAhead) out.push('   À VALIDER PAR LUI : ' + (it.goAhead ? (it.goAhead[L] || it.goAhead.fr) : ''));
    });
    (list.notes || []).forEach(function (n) { out.push('! ' + (n[L] || n.fr)); });
    return out.join('\n');
  }

  return { build: build, toText: toText, stats: stats, fmtKeyOf: fmtKeyOf };
});

/* Exécution sous Node : node js/actions.js --from index.html --out data/actions */
if (typeof module !== 'undefined' && module.exports && typeof require !== 'undefined' && require.main === module) {
  var fs = require('fs');
  var path = require('path');
  var args = process.argv.slice(2);
  function arg(name, dflt) {
    var i = args.indexOf('--' + name);
    return i >= 0 ? args[i + 1] : dflt;
  }
  var from = arg('from', 'index.html');
  var outDir = arg('out', 'data/actions');
  var date = arg('date', new Date().toISOString().slice(0, 10));
  var html = fs.readFileSync(from, 'utf8');
  var m = html.match(/window\.__SNAPSHOT__ = (\{[\s\S]*?\});<\/script>/);
  if (!m) { console.error('snapshot not found in ' + from); process.exit(1); }
  var snapshot = JSON.parse(m[1]);
  var list = module.exports.build({ snapshot: snapshot, date: date });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, date + '.json'), JSON.stringify(list, null, 1));
  fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(list, null, 1));
  fs.writeFileSync(path.join(outDir, date + '.txt'), module.exports.toText(list, 'fr'));
  var files = fs.readdirSync(outDir).filter(function (f) { return /\.json$/.test(f) && f !== 'latest.json'; }).sort();
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ dates: files.map(function (f) { return f.replace('.json', ''); }) }, null, 1));
  console.log('actions ' + date + ' : ' + list.items.length + ' éléments -> ' + outDir);
}
