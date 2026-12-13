(function () {
  'use strict';

  var INK = '#46322b';
  var SKIN_LIGHT = '#ffefe0';
  var SKIN_BASE = '#ffdcc2';
  var SKIN_SHADOW = '#ebb898';
  var BLUSH = '#ff988d';
  var EYE_DARK = '#362625';

  var TOOLS = {
    claude: {
      hairMain: '#6e3f2e',
      hairDark: '#4f2a1d',
      hairLight: '#965941',
      hairShine: '#ba7a5e',
      outfitMain: '#e27d5b',
      outfitDark: '#ba5a3c',
      outfitLight: '#f4a384',
      sleeveMain: '#e27d5b',
      sleeveDark: '#ba5a3c',
      cuffMain: '#fff4e3',
      innerMain: '#fff5e6',
      innerShade: '#ead5ba',
      accent: '#ffad92',
      accentDeep: '#c75a3b',
      gold: '#f4c76e',
      eyeTint: '#e88c66',
      chairMain: '#d9896b',
      chairDark: '#b2654a',
      chairLight: '#f0ab8e',
      cupMain: '#eb906e',
      cupShade: '#c66848',
      cupRim: '#fff5e6',
      sparkMain: '#f5b37f',
      sparkAlt: '#ffd59e',
    },
    codex: {
      hairMain: '#2b414f',
      hairDark: '#1b2b36',
      hairLight: '#436678',
      hairShine: '#6999ad',
      outfitMain: '#47b28f',
      outfitDark: '#2d8267',
      outfitLight: '#7ce0be',
      sleeveMain: '#47b28f',
      sleeveDark: '#2d8267',
      cuffMain: '#2d3f4c',
      innerMain: '#2d3f4c',
      innerShade: '#1f2d38',
      accent: '#82e8c2',
      accentDeep: '#2a775f',
      gold: '#d8f5bc',
      eyeTint: '#65d9b2',
      chairMain: '#5e9d87',
      chairDark: '#3f7261',
      chairLight: '#85c0aa',
      cupMain: '#58c09d',
      cupShade: '#389073',
      cupRim: '#ebfff7',
      sparkMain: '#7ee6c0',
      sparkAlt: '#c9f5d7',
    },
    antigravity: {
      hairMain: '#56457d',
      hairDark: '#3b2e5c',
      hairLight: '#7f6bb0',
      hairShine: '#ab98d9',
      outfitMain: '#8e74d1',
      outfitDark: '#664ea6',
      outfitLight: '#baa4f2',
      sleeveMain: '#faf6ff',
      sleeveDark: '#e1d6f4',
      cuffMain: '#8e74d1',
      innerMain: '#faf6ff',
      innerShade: '#dfd3f4',
      accent: '#c8b2ff',
      accentDeep: '#6a50b0',
      gold: '#f7d16e',
      eyeTint: '#b396ff',
      chairMain: '#8c77b8',
      chairDark: '#685691',
      chairLight: '#b3a0d9',
      cupMain: '#a188de',
      cupShade: '#7960b5',
      cupRim: '#f9f4ff',
      sparkMain: '#cbb5ff',
      sparkAlt: '#f7d67e',
    },
  };

  var VALID_STATES = {
    working: 'working',
    idle: 'idle',
    done: 'idle',
    waiting: 'waiting',
    error: 'error',
    offline: 'offline',
  };

  var renderSeq = 0;

  function normalizeTool(tool) {
    var key = String(tool || 'claude').toLowerCase();
    return TOOLS[key] ? key : 'claude';
  }

  function normalizeState(state) {
    var key = String(state || 'idle').toLowerCase();
    return VALID_STATES[key] || 'offline';
  }

  function renderDefs(id, t) {
    return (
      '<defs>' +
        '<linearGradient id="' + id + '-skin" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + SKIN_LIGHT + '"/>' +
          '<stop offset="100%" stop-color="' + SKIN_BASE + '"/>' +
        '</linearGradient>' +
        '<linearGradient id="' + id + '-hair" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + t.hairLight + '"/>' +
          '<stop offset="55%" stop-color="' + t.hairMain + '"/>' +
          '<stop offset="100%" stop-color="' + t.hairDark + '"/>' +
        '</linearGradient>' +
        '<linearGradient id="' + id + '-outfit" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + t.outfitLight + '"/>' +
          '<stop offset="42%" stop-color="' + t.outfitMain + '"/>' +
          '<stop offset="100%" stop-color="' + t.outfitDark + '"/>' +
        '</linearGradient>' +
        '<linearGradient id="' + id + '-chair" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + t.chairLight + '"/>' +
          '<stop offset="55%" stop-color="' + t.chairMain + '"/>' +
          '<stop offset="100%" stop-color="' + t.chairDark + '"/>' +
        '</linearGradient>' +
        '<linearGradient id="' + id + '-cup" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="' + t.cupMain + '"/>' +
          '<stop offset="100%" stop-color="' + t.cupShade + '"/>' +
        '</linearGradient>' +
      '</defs>'
    );
  }

  function renderChair(id, t) {
    return (
      '<g class="ca-chair">' +
        '<ellipse cx="100" cy="186" rx="44" ry="6.5" fill="#5c4338" opacity="0.16"/>' +
        '<path d="M64 132C64 114 78 107 100 107C122 107 136 114 136 132L134 172C134 178 128 182 119 182H81C72 182 66 178 66 172Z" fill="url(#' + id + '-chair)" stroke="' + INK + '" stroke-width="2.6" stroke-linejoin="round"/>' +
        '<path d="M72 121Q100 113 128 121" stroke="' + t.chairLight + '" stroke-width="2.6" stroke-linecap="round" opacity="0.8"/>' +
        '<path d="M73 166Q100 171 127 166" stroke="' + t.chairDark + '" stroke-width="1.6" stroke-linecap="round" opacity="0.45"/>' +
      '</g>'
    );
  }

  function renderBackHair(tool, id, t) {
    if (tool === 'claude') {
      return (
        '<g class="ca-hair-back">' +
          '<path d="M51 74C44 92 46 116 61 124C69 128 77 125 81 119L119 119C123 125 131 128 139 124C154 116 156 92 149 74C144 45 125 35 100 35C75 35 56 45 51 74Z" fill="' + t.hairDark + '" stroke="' + INK + '" stroke-width="2.8" stroke-linejoin="round"/>' +
          '<path d="M54 96C52 108 58 117 68 119M146 96C148 108 142 117 132 119" stroke="' + t.hairMain + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '</g>'
      );
    }
    if (tool === 'codex') {
      return (
        '<g class="ca-hair-back">' +
          '<path d="M54 78C50 92 54 105 63 111L137 111C146 105 150 92 146 78C143 46 125 34 100 34C75 34 57 46 54 78Z" fill="' + t.hairDark + '" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
        '</g>'
      );
    }
    return (
      '<g class="ca-hair-back">' +
        '<circle cx="52" cy="52" r="14.5" fill="url(#' + id + '-hair)" stroke="' + INK + '" stroke-width="2.7"/>' +
        '<path d="M44 46C48 41 55 41 59 45" stroke="' + t.hairShine + '" stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>' +
        '<circle cx="148" cy="52" r="14.5" fill="url(#' + id + '-hair)" stroke="' + INK + '" stroke-width="2.7"/>' +
        '<path d="M141 45C145 41 152 41 156 46" stroke="' + t.hairShine + '" stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>' +
        '<path d="M56 62Q64 56 66 48" stroke="' + t.outfitLight + '" stroke-width="3.6" stroke-linecap="round"/>' +
        '<path d="M144 62Q136 56 134 48" stroke="' + t.outfitLight + '" stroke-width="3.6" stroke-linecap="round"/>' +
        '<path d="M55 82C49 97 51 114 60 122C66 125 71 120 72 114L128 114C129 120 134 125 140 122C149 114 151 97 145 82C141 51 124 38 100 38C76 38 59 51 55 82Z" fill="' + t.hairDark + '" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
      '</g>'
    );
  }

  function renderTorso(tool, id, t) {
    var baseBody =
      '<path d="M75 130C75 124 85 123 100 123C115 123 125 124 125 130L131 174C132 179 119 184 100 184C81 184 68 179 69 174Z" fill="url(#' + id + '-outfit)" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>';

    if (tool === 'claude') {
      return (
        '<g class="ca-torso">' +
          baseBody +
          '<path d="M88 124L100 150L112 124Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="2" stroke-linejoin="round"/>' +
          '<path d="M88 124Q91 135 99 133L100 127Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.9" stroke-linejoin="round"/>' +
          '<path d="M112 124Q109 135 101 133L100 127Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.9" stroke-linejoin="round"/>' +
          '<path d="M95 134L100 136.5L105 134L104 139L100 137L96 139Z" fill="' + t.accentDeep + '" stroke="' + INK + '" stroke-width="1.5" stroke-linejoin="round"/>' +
          '<circle cx="100" cy="136.5" r="2.1" fill="' + t.gold + '" stroke="' + INK + '" stroke-width="1.2"/>' +
          '<path d="M100 150V182" stroke="' + t.outfitDark + '" stroke-width="2.2" stroke-linecap="round"/>' +
          '<circle cx="100" cy="156" r="2.2" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.3"/>' +
          '<circle cx="100" cy="166" r="2.2" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.3"/>' +
          '<circle cx="100" cy="176" r="2.2" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.3"/>' +
          '<path d="M77 166H88M112 166H123" stroke="' + t.outfitDark + '" stroke-width="1.8" stroke-linecap="round" opacity="0.65"/>' +
          '<path d="M114 140V148M110.5 142L117.5 146M117.5 142L110.5 146" stroke="' + t.gold + '" stroke-width="1.8" stroke-linecap="round"/>' +
        '</g>'
      );
    }

    if (tool === 'codex') {
      return (
        '<g class="ca-torso">' +
          baseBody +
          '<path d="M76 129Q100 140 124 129Q125 123 114 122H86Q75 123 76 129Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="2.3" stroke-linejoin="round"/>' +
          '<path d="M84 127Q100 135 116 127" stroke="' + t.accent + '" stroke-width="1.9" stroke-linecap="round"/>' +
          '<path d="M100 135V183" stroke="' + t.innerMain + '" stroke-width="2.6" stroke-linecap="round"/>' +
          '<rect x="97.8" y="139" width="4.4" height="6" rx="1.8" fill="' + t.gold + '" stroke="' + INK + '" stroke-width="1.3"/>' +
          '<path d="M92 134C91 143 90 149 91 154M108 134C109 143 110 149 109 154" stroke="#eefcf6" stroke-width="2.1" stroke-linecap="round"/>' +
          '<circle cx="91" cy="155" r="1.7" fill="' + t.innerMain + '"/>' +
          '<circle cx="109" cy="155" r="1.7" fill="' + t.innerMain + '"/>' +
          '<path d="M72 174Q100 179 128 174" stroke="' + t.innerMain + '" stroke-width="3.2" stroke-linecap="round"/>' +
          '<rect x="114.5" y="144" width="6.5" height="6.5" rx="1.5" stroke="#e9fff5" stroke-width="1.5"/>' +
          '<circle cx="114.5" cy="144" r="1.4" fill="#e9fff5"/>' +
          '<circle cx="121" cy="144" r="1.4" fill="#e9fff5"/>' +
          '<circle cx="114.5" cy="150.5" r="1.4" fill="#e9fff5"/>' +
          '<circle cx="121" cy="150.5" r="1.4" fill="#e9fff5"/>' +
        '</g>'
      );
    }

    return (
      '<g class="ca-torso">' +
        '<path d="M75 130C75 124 85 123 100 123C115 123 125 124 125 130L131 174C132 179 119 184 100 184C81 184 68 179 69 174Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
        '<path d="M79 128L89 126L100 145L111 126L121 128L128 175C128 180 116 183 100 183C84 183 72 180 72 175Z" fill="url(#' + id + '-outfit)" stroke="' + INK + '" stroke-width="2.3" stroke-linejoin="round"/>' +
        '<path d="M87 128L100 149L113 128" stroke="' + t.gold + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M88 124Q91 134 99 133L100 127Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.9" stroke-linejoin="round"/>' +
        '<path d="M112 124Q109 134 101 133L100 127Z" fill="' + t.innerMain + '" stroke="' + INK + '" stroke-width="1.9" stroke-linejoin="round"/>' +
        '<path d="M100 133L105 142H95Z" fill="' + t.gold + '" stroke="' + INK + '" stroke-width="1.5" stroke-linejoin="round"/>' +
        '<path d="M76 173Q100 178 124 173" stroke="' + t.accent + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '<path d="M85 162L86.4 165L89.5 166.2L86.4 167.4L85 170.5L83.6 167.4L80.5 166.2L83.6 165Z" fill="' + t.gold + '"/>' +
        '<path d="M115 162L116.4 165L119.5 166.2L116.4 167.4L115 170.5L113.6 167.4L110.5 166.2L113.6 165Z" fill="' + t.gold + '"/>' +
      '</g>'
    );
  }

  function renderEyes(state, t) {
    if (state === 'idle') {
      return (
        '<g class="ca-eyes">' +
          '<path d="M73 91Q81 82 89 91" stroke="' + EYE_DARK + '" stroke-width="3.2" stroke-linecap="round"/>' +
          '<path d="M88 89L91 87.5" stroke="' + EYE_DARK + '" stroke-width="2.1" stroke-linecap="round"/>' +
          '<path d="M111 91Q119 82 127 91" stroke="' + EYE_DARK + '" stroke-width="3.2" stroke-linecap="round"/>' +
          '<path d="M112 89L109 87.5" stroke="' + EYE_DARK + '" stroke-width="2.1" stroke-linecap="round"/>' +
        '</g>'
      );
    }

    if (state === 'error') {
      return (
        '<g class="ca-eyes">' +
          '<path d="M75 84L87 95M87 84L75 95" stroke="' + EYE_DARK + '" stroke-width="3.3" stroke-linecap="round"/>' +
          '<path d="M113 84L125 95M125 84L113 95" stroke="' + EYE_DARK + '" stroke-width="3.3" stroke-linecap="round"/>' +
        '</g>'
      );
    }

    if (state === 'offline') {
      return (
        '<g class="ca-eyes">' +
          '<path d="M73 89Q81 96 89 89" stroke="' + EYE_DARK + '" stroke-width="3" stroke-linecap="round"/>' +
          '<path d="M76 93L75 95.5M81 94.5V97M86 93L87 95.5" stroke="' + EYE_DARK + '" stroke-width="1.6" stroke-linecap="round"/>' +
          '<path d="M111 89Q119 96 127 89" stroke="' + EYE_DARK + '" stroke-width="3" stroke-linecap="round"/>' +
          '<path d="M114 93L113 95.5M119 94.5V97M124 93L125 95.5" stroke="' + EYE_DARK + '" stroke-width="1.6" stroke-linecap="round"/>' +
        '</g>'
      );
    }

    var eyeRy = state === 'waiting' ? '8.8' : '7.9';
    var eyeCy = state === 'working' ? '90' : '88.5';
    var glowCy = state === 'working' ? '93.2' : '92';
    var glintY = state === 'working' ? '86.4' : '84.8';
    var lashY = state === 'working' ? '83.5' : '81.5';

    return (
      '<g class="ca-eyes">' +
        '<ellipse cx="81" cy="' + eyeCy + '" rx="6.6" ry="' + eyeRy + '" fill="' + EYE_DARK + '"/>' +
        '<ellipse cx="81" cy="' + glowCy + '" rx="4.2" ry="2.6" fill="' + t.eyeTint + '" opacity="0.88"/>' +
        '<circle cx="78.2" cy="' + glintY + '" r="2.4" fill="#ffffff"/>' +
        '<circle cx="83.6" cy="' + (Number(glintY) + 5.2).toFixed(1) + '" r="1.15" fill="#ffffff"/>' +
        '<path d="M72.5 ' + lashY + 'Q81 ' + (Number(lashY) - 4).toFixed(1) + ' 89 ' + (Number(lashY) + 0.5).toFixed(1) + '" stroke="' + EYE_DARK + '" stroke-width="2.6" stroke-linecap="round"/>' +

        '<ellipse cx="119" cy="' + eyeCy + '" rx="6.6" ry="' + eyeRy + '" fill="' + EYE_DARK + '"/>' +
        '<ellipse cx="119" cy="' + glowCy + '" rx="4.2" ry="2.6" fill="' + t.eyeTint + '" opacity="0.88"/>' +
        '<circle cx="116.2" cy="' + glintY + '" r="2.4" fill="#ffffff"/>' +
        '<circle cx="121.6" cy="' + (Number(glintY) + 5.2).toFixed(1) + '" r="1.15" fill="#ffffff"/>' +
        '<path d="M111 ' + (Number(lashY) + 0.5).toFixed(1) + 'Q119 ' + (Number(lashY) - 4).toFixed(1) + ' 127.5 ' + lashY + '" stroke="' + EYE_DARK + '" stroke-width="2.6" stroke-linecap="round"/>' +
      '</g>'
    );
  }

  function renderBrowsAndMouth(state, t) {
    if (state === 'working') {
      return (
        '<path d="M74 77Q81 75 88 78.5M126 77Q119 75 112 78.5" stroke="' + t.hairDark + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '<path d="M95 103.5Q100 108 105 103.5" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round"/>'
      );
    }
    if (state === 'idle') {
      return (
        '<path d="M74 76.5Q81 73.5 87 76.5M113 76.5Q119 73.5 126 76.5" stroke="' + t.hairDark + '" stroke-width="2.1" stroke-linecap="round"/>' +
        '<path d="M94 103Q97 107 100 103.5Q103 107 106 103" stroke="' + INK + '" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>'
      );
    }
    if (state === 'waiting') {
      return (
        '<path d="M74 74.5Q81 71 88 74.5M112 74.5Q119 71 126 74.5" stroke="' + t.hairDark + '" stroke-width="2.1" stroke-linecap="round"/>' +
        '<ellipse cx="100" cy="105" rx="3.7" ry="4.1" fill="#d97268" stroke="' + INK + '" stroke-width="1.9"/>' +
        '<ellipse cx="100" cy="106.8" rx="2" ry="1.3" fill="#ffaba1"/>'
      );
    }
    if (state === 'error') {
      return (
        '<path d="M73 78.5Q81 74 88 73.5M127 78.5Q119 74 112 73.5" stroke="' + t.hairDark + '" stroke-width="2.3" stroke-linecap="round"/>' +
        '<path d="M90.5 105.5Q93.7 101.5 96.8 105.5Q100 109.5 103.2 105.5Q106.3 101.5 109.5 105.5" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '<g class="ca-sweat">' +
          '<path d="M66 67C62.5 73 61.5 76.5 64 78.5C66.5 80.5 69.5 78.5 69 75.5C68.6 73 67.4 70 66 67Z" fill="#95d8f7" stroke="#4d89ad" stroke-width="1.5" stroke-linejoin="round"/>' +
          '<circle cx="65" cy="75.2" r="1.1" fill="#ffffff"/>' +
        '</g>'
      );
    }
    return (
      '<path d="M74 78Q81 76.8 87 78M113 78Q119 76.8 126 78" stroke="' + t.hairDark + '" stroke-width="2" stroke-linecap="round"/>' +
      '<circle cx="100" cy="105" r="2.4" fill="#d9897e" stroke="' + INK + '" stroke-width="1.7"/>'
    );
  }

  function renderFrontHair(tool, id, t) {
    if (tool === 'claude') {
      return (
        '<g class="ca-hair-front">' +
          '<path d="M56 80C54 53 71 38 100 38C129 38 146 53 144 80C139 74 134 65 130 57C126 67 119 74 111 76C110 69 107 62 103 57C98 67 89 75 78 77C77 70 76 64 73 59C68 68 62 75 56 80Z" fill="url(#' + id + '-hair)" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
          '<path d="M98 39C96 27 107 20 112 27C106 27 103 32 104 39" fill="url(#' + id + '-hair)" stroke="' + INK + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M71 53Q85 48 97 51M109 51Q121 49 131 55" stroke="' + t.hairShine + '" stroke-width="3" stroke-linecap="round" opacity="0.72"/>' +
          '<g class="ca-hairclip">' +
            '<path d="M68 57V65M64.5 59L71.5 63M71.5 59L64.5 63" stroke="' + t.gold + '" stroke-width="2.4" stroke-linecap="round"/>' +
            '<circle cx="68" cy="61" r="1.8" fill="#fff6df"/>' +
          '</g>' +
          '<g class="ca-glasses">' +
            '<circle cx="81" cy="89" r="13.5" fill="#fffdf8" fill-opacity="0.16" stroke="#9e6d40" stroke-width="2.2"/>' +
            '<circle cx="119" cy="89" r="13.5" fill="#fffdf8" fill-opacity="0.16" stroke="#9e6d40" stroke-width="2.2"/>' +
            '<path d="M94.5 89Q100 86 105.5 89M67.5 88L59 86.5M132.5 88L141 86.5" stroke="#9e6d40" stroke-width="2.2" stroke-linecap="round"/>' +
            '<path d="M73.5 82.5L77.5 79M111.5 82.5L115.5 79" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" opacity="0.55"/>' +
          '</g>' +
        '</g>'
      );
    }

    if (tool === 'codex') {
      return (
        '<g class="ca-hair-front">' +
          '<path d="M55 77C54 51 70 36 96 36C95 28 103 24 109 30C115 29 124 34 128 41C139 47 146 60 145 77C138 71 134 62 128 56C125 66 118 74 108 77C109 69 106 61 101 56C96 66 88 74 77 77C77 69 75 63 72 58C67 66 61 73 55 77Z" fill="url(#' + id + '-hair)" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
          '<path d="M72 51Q87 45 100 49M111 49Q122 48 131 54" stroke="' + t.hairShine + '" stroke-width="3" stroke-linecap="round" opacity="0.7"/>' +
          '<g class="ca-headphones">' +
            '<path d="M50 84C50 30 150 30 150 84" stroke="' + INK + '" stroke-width="9.6" stroke-linecap="round"/>' +
            '<path d="M50 84C50 30 150 30 150 84" stroke="' + t.innerMain + '" stroke-width="5.2" stroke-linecap="round"/>' +
            '<path d="M68 43.5Q100 31.5 132 43.5" stroke="' + t.accent + '" stroke-width="2.8" stroke-linecap="round"/>' +
            '<rect x="44" y="74" width="12.5" height="25" rx="6.2" fill="' + t.outfitMain + '" stroke="' + INK + '" stroke-width="2.4"/>' +
            '<rect x="52.5" y="77" width="5" height="19" rx="2.5" fill="' + t.innerMain + '"/>' +
            '<circle cx="49" cy="86.5" r="2.2" fill="' + t.gold + '"/>' +
            '<rect x="143.5" y="74" width="12.5" height="25" rx="6.2" fill="' + t.outfitMain + '" stroke="' + INK + '" stroke-width="2.4"/>' +
            '<rect x="142.5" y="77" width="5" height="19" rx="2.5" fill="' + t.innerMain + '"/>' +
            '<circle cx="151" cy="86.5" r="2.2" fill="' + t.gold + '"/>' +
          '</g>' +
        '</g>'
      );
    }

    return (
      '<g class="ca-hair-front">' +
        '<path d="M56 80C55 53 72 39 100 39C128 39 145 53 144 80C139 74 134 65 131 58C128 69 120 75 111 75C108 69 105 63 101 58C97 65 92 73 86 75C78 75 72 68 69 58C66 66 61 74 56 80Z" fill="url(#' + id + '-hair)" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
        '<path d="M57 76C54 91 56 104 61 112C63 103 63 92 61 81Z" fill="' + t.hairMain + '" stroke="' + INK + '" stroke-width="2.2" stroke-linejoin="round"/>' +
        '<path d="M143 76C146 91 144 104 139 112C137 103 137 92 139 81Z" fill="' + t.hairMain + '" stroke="' + INK + '" stroke-width="2.2" stroke-linejoin="round"/>' +
        '<path d="M72 52Q87 46 98 50M105 50Q117 46 129 53" stroke="' + t.hairShine + '" stroke-width="3.2" stroke-linecap="round" opacity="0.78"/>' +
        '<g class="ca-star-pin">' +
          '<path d="M64 51L66 56L71 58L66 60L64 65L62 60L57 58L62 56Z" fill="' + t.gold + '" stroke="' + INK + '" stroke-width="1.4" stroke-linejoin="round"/>' +
          '<path d="M136 51L138 56L143 58L138 60L136 65L134 60L129 58L134 56Z" fill="' + t.gold + '" stroke="' + INK + '" stroke-width="1.4" stroke-linejoin="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderHead(tool, state, id, t) {
    var blushOpacity = state === 'offline' ? '0.32' : state === 'error' ? '0.68' : '0.52';
    return (
      '<g class="ca-head">' +
        renderBackHair(tool, id, t) +
        '<path d="M92 117V129C92 132.5 108 132.5 108 129V117Z" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
        '<path d="M93 119Q100 125 107 119" fill="' + SKIN_SHADOW + '"/>' +
        '<path d="M59 83C51 82 50 95 59 97" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.5" stroke-linecap="round"/>' +
        '<path d="M57 87.5C54.5 88.5 54.5 92 57 93" stroke="' + SKIN_SHADOW + '" stroke-width="1.8" stroke-linecap="round"/>' +
        '<path d="M141 83C149 82 150 95 141 97" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.5" stroke-linecap="round"/>' +
        '<path d="M143 87.5C145.5 88.5 145.5 92 143 93" stroke="' + SKIN_SHADOW + '" stroke-width="1.8" stroke-linecap="round"/>' +
        '<path d="M58 84C58 54 75 46 100 46C125 46 142 54 142 84C142 106 126 121 100 121C74 121 58 106 58 84Z" fill="url(#' + id + '-skin)" stroke="' + INK + '" stroke-width="2.7" stroke-linejoin="round"/>' +
        '<path d="M64 72Q100 66 136 72" stroke="' + SKIN_SHADOW + '" stroke-width="3.2" stroke-linecap="round" opacity="0.35"/>' +
        '<ellipse cx="70.5" cy="99" rx="7.2" ry="4.2" fill="' + BLUSH + '" opacity="' + blushOpacity + '"/>' +
        '<ellipse cx="129.5" cy="99" rx="7.2" ry="4.2" fill="' + BLUSH + '" opacity="' + blushOpacity + '"/>' +
        '<circle cx="67.5" cy="97.5" r="1.1" fill="#ffffff" opacity="0.65"/>' +
        '<circle cx="132.5" cy="97.5" r="1.1" fill="#ffffff" opacity="0.65"/>' +
        '<path d="M99 95.5Q100 96.7 101 95.5" stroke="' + SKIN_SHADOW + '" stroke-width="1.8" stroke-linecap="round"/>' +
        renderEyes(state, t) +
        renderBrowsAndMouth(state, t) +
        renderFrontHair(tool, id, t) +
      '</g>'
    );
  }

  function renderWorkingArmsAndProps(t) {
    return (
      '<g class="ca-arms-working">' +
        '<g class="ca-arm-l">' +
          '<path d="M76 131C63 136 55 148 59 158C62 165 71 167 79 166" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M76 131C63 136 55 148 59 158C62 165 71 167 79 166" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M72 165.5L78.5 166" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
        '</g>' +
        '<g class="ca-arm-r">' +
          '<path d="M124 131C137 136 145 148 141 158C138 165 129 167 121 166" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M124 131C137 136 145 148 141 158C138 165 129 167 121 166" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M128 165.5L121.5 166" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
        '</g>' +
        '<g class="ca-keyboard">' +
          '<path d="M63 167H137L143 184C143.8 186.2 142.3 188.5 139.8 188.5H60.2C57.7 188.5 56.2 186.2 57 184Z" fill="#e9dfd0" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>' +
          '<path d="M61 185.5H139" stroke="#bfb09c" stroke-width="2.6" stroke-linecap="round"/>' +
          '<g fill="#fffdf8" stroke="#a69581" stroke-width="1.15">' +
            '<rect x="66.5" y="170.8" width="7.2" height="4.4" rx="1.2"/>' +
            '<rect x="75.5" y="170.8" width="7.2" height="4.4" rx="1.2"/>' +
            '<rect x="84.5" y="170.8" width="7.2" height="4.4" rx="1.2"/>' +
            '<rect x="93.5" y="170.8" width="7.2" height="4.4" rx="1.2"/>' +
            '<rect x="102.5" y="170.8" width="7.2" height="4.4" rx="1.2"/>' +
            '<rect x="111.5" y="170.8" width="7.2" height="4.4" rx="1.2"/>' +
            '<rect x="120.5" y="170.8" width="11.5" height="4.4" rx="1.2"/>' +
            '<rect x="65" y="177.2" width="11.5" height="4.4" rx="1.2"/>' +
            '<rect x="78.5" y="177.2" width="41.5" height="4.4" rx="1.2"/>' +
            '<rect x="122" y="177.2" width="12" height="4.4" rx="1.2"/>' +
          '</g>' +
          '<circle class="ca-kb-led" cx="135.5" cy="173" r="2.1" fill="' + t.accent + '" stroke="' + INK + '" stroke-width="1"/>' +
        '</g>' +
        '<g class="ca-hand-l">' +
          '<ellipse cx="83" cy="168.5" rx="7.8" ry="6.2" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
          '<path d="M87.5 166.5C89.5 167 90 169.5 88 171" stroke="' + SKIN_SHADOW + '" stroke-width="1.6" stroke-linecap="round"/>' +
          '<path d="M77 159L75.5 156M82 158.5V155.5" stroke="' + t.accentDeep + '" stroke-width="1.8" stroke-linecap="round"/>' +
        '</g>' +
        '<g class="ca-hand-r">' +
          '<ellipse cx="117" cy="168.5" rx="7.8" ry="6.2" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
          '<path d="M112.5 166.5C110.5 167 110 169.5 112 171" stroke="' + SKIN_SHADOW + '" stroke-width="1.6" stroke-linecap="round"/>' +
          '<path d="M123 159L124.5 156M118 158.5V155.5" stroke="' + t.accentDeep + '" stroke-width="1.8" stroke-linecap="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderWorkingFx(t) {
    return (
      '<g class="ca-fx ca-fx-working">' +
        '<g class="ca-spark-1">' +
          '<path d="M34 128L36 133L41 135L36 137L34 142L32 137L27 135L32 133Z" fill="' + t.sparkMain + '" stroke="' + INK + '" stroke-width="1.5" stroke-linejoin="round"/>' +
        '</g>' +
        '<g class="ca-spark-2">' +
          '<path d="M161 124L165 128L161 132M169 124L173 128L169 132" stroke="' + t.accentDeep + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</g>' +
        '<g class="ca-spark-3">' +
          '<path d="M164 38L165.8 42.2L170 44L165.8 45.8L164 50L162.2 45.8L158 44L162.2 42.2Z" fill="' + t.sparkAlt + '" stroke="' + INK + '" stroke-width="1.4" stroke-linejoin="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderIdleArmsAndProps(id, t) {
    return (
      '<g class="ca-arms-idle">' +
        '<g class="ca-arm-l">' +
          '<path d="M76 131C64 137 59 152 65 161C70 167 80 168 89 166" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M76 131C64 137 59 152 65 161C70 167 80 168 89 166" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M82 167L88.5 166" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<ellipse cx="92.5" cy="166" rx="7.2" ry="5.8" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
        '</g>' +
        '<g class="ca-tea-arm">' +
          '<path d="M124 132C139 140 147 155 140 162C134 166 132 155 137 143" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M124 132C139 140 147 155 140 162C134 166 132 155 137 143" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M134.8 148.5L137.2 142.8" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<g class="ca-teacup">' +
            '<path d="M164 127.5C174 126.5 174.5 140.5 163.5 141" fill="none" stroke="' + INK + '" stroke-width="4.6" stroke-linecap="round"/>' +
            '<path d="M164 127.5C172.8 126.8 173.2 140 163.5 140.6" fill="none" stroke="' + t.cupMain + '" stroke-width="2.2" stroke-linecap="round"/>' +
            '<path d="M136.5 121.5H165.5L163 141C162.2 146.5 157 149.5 151 149.5C145 149.5 139.8 146.5 139 141Z" fill="url(#' + id + '-cup)" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/>' +
            '<path d="M141 136Q151 140 161 136" stroke="' + t.cupRim + '" stroke-width="2.4" stroke-linecap="round" opacity="0.9"/>' +
            '<ellipse cx="151" cy="121.5" rx="14.5" ry="4.6" fill="' + t.cupRim + '" stroke="' + INK + '" stroke-width="2.3"/>' +
            '<ellipse cx="151" cy="122" rx="11" ry="2.9" fill="#c78a4e"/>' +
            '<path d="M145.5 122Q151 123.6 156.5 122" stroke="#f0c792" stroke-width="1.4" stroke-linecap="round"/>' +
          '</g>' +
          '<ellipse cx="138" cy="138" rx="6.9" ry="6.2" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
          '<path d="M141 135.5C143 136.5 143 139.5 141 140.5" stroke="' + SKIN_SHADOW + '" stroke-width="1.6" stroke-linecap="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderIdleFx(t) {
    return (
      '<g class="ca-fx ca-fx-idle">' +
        '<path class="ca-steam-1" d="M147 112C142.5 105.5 151.5 100 147 92.5C144 87.5 147 83 149.5 79.5" stroke="' + INK + '" stroke-width="3.6" stroke-linecap="round" opacity="0.28"/>' +
        '<path class="ca-steam-1" d="M147 112C142.5 105.5 151.5 100 147 92.5C144 87.5 147 83 149.5 79.5" stroke="#fffbf2" stroke-width="2.2" stroke-linecap="round" opacity="0.95"/>' +
        '<path class="ca-steam-2" d="M157 110C161.5 103.5 153.5 98 158 90.5C161 85.5 158 81 155.5 77.5" stroke="' + INK + '" stroke-width="3.4" stroke-linecap="round" opacity="0.25"/>' +
        '<path class="ca-steam-2" d="M157 110C161.5 103.5 153.5 98 158 90.5C161 85.5 158 81 155.5 77.5" stroke="#fffbf2" stroke-width="2" stroke-linecap="round" opacity="0.92"/>' +
      '</g>'
    );
  }

  function renderWaitingArmsAndProps(t) {
    return (
      '<g class="ca-arms-waiting">' +
        '<g class="ca-arm-l">' +
          '<path d="M76 131C65 138 61 154 64 166" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round"/>' +
          '<path d="M76 131C65 138 61 154 64 166" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<path d="M63.5 160L64 166" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<ellipse cx="67.5" cy="170.5" rx="7.4" ry="6" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
        '</g>' +
        '<g class="ca-raise-arm">' +
          '<path d="M124 131C146 125 164 106 173 68" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round"/>' +
          '<path d="M124 131C146 125 164 106 173 68" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<path d="M171.5 74L173 68" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<g class="ca-wave-hand">' +
            '<path d="M167 64C164 58 165 49 169.5 46.5C172 45 174 47 174.5 50C176.5 45 180.5 46 181 50.5C183.5 48 187 50.5 185.5 55.5C184 60.5 181 65 176 67C172 68.5 168.5 67 167 64Z" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
            '<path d="M165 59C161.5 57.5 161 53.5 164 52.5C166 51.8 168 53.5 168.5 56" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
            '<path d="M185.5 39.5Q190.5 44.5 189.5 51.5M190.5 43Q194 47 193 52" stroke="' + t.accent + '" stroke-width="2.1" stroke-linecap="round"/>' +
          '</g>' +
        '</g>' +
      '</g>'
    );
  }

  function renderWaitingFx(t) {
    return (
      '<g class="ca-fx ca-fx-waiting">' +
        '<g class="ca-wait-bubble">' +
          '<path d="M19 10H45C50 10 54 14 54 19V25C54 30 50 34 45 34H39L42 40L33 34H19C14 34 10 30 10 25V19C10 14 14 10 19 10Z" fill="#fff7e6" stroke="' + INK + '" stroke-width="2.3" stroke-linejoin="round"/>' +
          '<circle class="ca-wait-dot-1" cx="22.5" cy="22" r="2.7" fill="' + t.accentDeep + '"/>' +
          '<circle class="ca-wait-dot-2" cx="32" cy="22" r="2.7" fill="' + t.accentDeep + '"/>' +
          '<circle class="ca-wait-dot-3" cx="41.5" cy="22" r="2.7" fill="' + t.accentDeep + '"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderErrorArmsAndProps(t) {
    return (
      '<g class="ca-arms-error">' +
        '<g class="ca-panic-arm-l">' +
          '<path d="M76 131C59 133 45 124 39 109" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round"/>' +
          '<path d="M76 131C59 133 45 124 39 109" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<path d="M41.2 114L39 109" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<path d="M34 106C29.5 103 28.5 96.5 32 94.5C34 93.3 36 95 36.5 97C37.5 93 41 93.5 41.8 97.5C44 96.5 46.5 99 45 103.5C43.5 107.5 38.5 109 34 106Z" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
        '</g>' +
        '<g class="ca-panic-arm-r">' +
          '<path d="M124 131C141 133 155 124 161 109" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round"/>' +
          '<path d="M124 131C141 133 155 124 161 109" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<path d="M158.8 114L161 109" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<path d="M166 106C170.5 103 171.5 96.5 168 94.5C166 93.3 164 95 163.5 97C162.5 93 159 93.5 158.2 97.5C156 96.5 153.5 99 155 103.5C156.5 107.5 161.5 109 166 106Z" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderErrorFx() {
    return (
      '<g class="ca-fx ca-fx-error">' +
        '<g class="ca-alert-badge">' +
          '<path d="M170 10L184.5 36C185.6 38.1 184.1 40.8 181.6 40.8H158.4C155.9 40.8 154.4 38.1 155.5 36Z" fill="#ef6b61" stroke="' + INK + '" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<path d="M170 19.5V28.5" stroke="#fff8f0" stroke-width="3.1" stroke-linecap="round"/>' +
          '<circle cx="170" cy="34.2" r="1.95" fill="#fff8f0"/>' +
        '</g>' +
        '<path class="ca-zap-1" d="M31 62L23 72H30L24 83" stroke="#f27a66" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path class="ca-zap-2" d="M171 67L180 73L173 79L181 85" stroke="#f5b85b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</g>'
    );
  }

  function renderOfflineArmsAndProps(t) {
    return (
      '<g class="ca-arms-offline">' +
        '<g class="ca-arm-l">' +
          '<path d="M76 131C62 138 57 154 65 162C73 168 91 167 104 165" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M76 131C62 138 57 154 65 162C73 168 91 167 104 165" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M97 166L104 165" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<ellipse cx="109" cy="164.5" rx="7.4" ry="5.6" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
        '</g>' +
        '<g class="ca-arm-r">' +
          '<path d="M124 132C140 137 148 153 141 162C136 167 130 162 128 150L126 127" fill="none" stroke="' + INK + '" stroke-width="16.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M124 132C140 137 148 153 141 162C136 167 130 162 128 150L126 127" fill="none" stroke="' + t.sleeveMain + '" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M126.5 133L126 127" stroke="' + t.cuffMain + '" stroke-width="11.5" stroke-linecap="round"/>' +
          '<ellipse cx="125.5" cy="121.5" rx="7.2" ry="6" fill="' + SKIN_BASE + '" stroke="' + INK + '" stroke-width="2.4"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderOfflineFx() {
    return (
      '<g class="ca-fx ca-fx-offline">' +
        '<g class="ca-zzz-1">' +
          '<path d="M150 43H159L150 53H159" stroke="#fffaf0" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>' +
          '<path d="M150 43H159L150 53H159" stroke="#6d7891" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</g>' +
        '<g class="ca-zzz-2">' +
          '<path d="M164 28H174L164 39H174" stroke="#fffaf0" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>' +
          '<path d="M164 28H174L164 39H174" stroke="#7d89a3" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</g>' +
        '<g class="ca-zzz-3">' +
          '<path d="M177 14H188L177 26H188" stroke="#fffaf0" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>' +
          '<path d="M177 14H188L177 26H188" stroke="#909cb8" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</g>' +
      '</g>'
    );
  }

  function renderStateFx(state, t) {
    if (state === 'working') return renderWorkingFx(t);
    if (state === 'idle') return renderIdleFx(t);
    if (state === 'waiting') return renderWaitingFx(t);
    if (state === 'error') return renderErrorFx();
    return renderOfflineFx();
  }

  function renderPoseLayers(tool, state, id, t) {
    if (state === 'working') {
      return (
        renderChair(id, t) +
        renderTorso(tool, id, t) +
        renderHead(tool, state, id, t) +
        renderWorkingArmsAndProps(t)
      );
    }
    if (state === 'idle') {
      return (
        renderChair(id, t) +
        renderTorso(tool, id, t) +
        renderHead(tool, state, id, t) +
        renderIdleArmsAndProps(id, t)
      );
    }
    if (state === 'waiting') {
      return (
        renderChair(id, t) +
        renderTorso(tool, id, t) +
        renderWaitingArmsAndProps(t) +
        renderHead(tool, state, id, t)
      );
    }
    if (state === 'error') {
      return (
        renderChair(id, t) +
        renderTorso(tool, id, t) +
        renderErrorArmsAndProps(t) +
        renderHead(tool, state, id, t)
      );
    }
    return (
      renderChair(id, t) +
      renderTorso(tool, id, t) +
      renderHead(tool, state, id, t) +
      renderOfflineArmsAndProps(t)
    );
  }

  function renderCrewArt(tool, state) {
    var toolKey = normalizeTool(tool);
    var stateKey = normalizeState(state);
    var theme = TOOLS[toolKey];
    var id = 'ca' + (++renderSeq);

    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="none" ' +
        'class="crew-art ca-tool-' + toolKey + ' ca-state-' + stateKey + '" ' +
        'data-tool="' + toolKey + '" data-state="' + stateKey + '" ' +
        'aria-hidden="true" focusable="false">' +
        renderDefs(id, theme) +
        '<g class="ca-character">' +
          renderPoseLayers(toolKey, stateKey, id, theme) +
        '</g>' +
        renderStateFx(stateKey, theme) +
      '</svg>'
    );
  }

  window.renderCrewArt = renderCrewArt;
})();
