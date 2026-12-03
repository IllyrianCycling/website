/* ILLYRIAN CYCLING - BESPOKE BLOCK RENDERER
 * Duration selectors (03 / 05 / 07) drive the load-model preview.
 * Reuses window.ILLYRIAN.itineraries.
 */
(function () {
  const data = (window.ILLYRIAN && window.ILLYRIAN.itineraries) || [];
  const group = document.querySelector('.bespoke-duration');
  const tagline = document.querySelector('.bespoke-preview-tagline');
  const model = document.getElementById('bespoke-load-model');

  function loadClass(label) {
    return 'sg-load sg-load-' + label.toLowerCase().replace(/[^a-z]/g, '');
  }

  function createSpan(className, text) {
    var span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  }

  function render(it) {
    if (!it) return;

    if (group) {
      group.querySelectorAll('.bespoke-duration-btn').forEach(function (btn) {
        var active = btn.dataset.id === it.id;
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    if (tagline) {
      tagline.replaceChildren(
        createSpan('tagline-name', it.name),
        createSpan('tagline-sep', ' \u00B7 '),
        createSpan('tagline-desc', it.tagline)
      );
    }

    if (model) {
      var loadModel = Array.isArray(it.loadModel) ? it.loadModel : [];
      model.replaceChildren.apply(model, loadModel.map(function (label) {
        var text = String(label);
        return createSpan(loadClass(text), text);
      }));
    }
  }

  if (group) {
    group.addEventListener('click', function (e) {
      var btn = e.target.closest('.bespoke-duration-btn');
      if (!btn) return;
      var it = null;
      for (var i = 0; i < data.length; i++) {
        if (data[i].id === btn.dataset.id) { it = data[i]; break; }
      }
      render(it);
    });
  }

  if (data.length && group) {
    var featured = (window.ILLYRIAN && window.ILLYRIAN.featuredItinerary) || data[0].id;
    var initial = null;
    for (var j = 0; j < data.length; j++) {
      if (data[j].id === featured) { initial = data[j]; break; }
    }
    render(initial || data[0]);
  }
})();