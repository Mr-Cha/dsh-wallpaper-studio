/* @mr-cha/dsh-wallpaper — browser half.
 * Hand-written ModuleLoader wrapper so the plugin needs no build step.
 * All network and credential work stays in the Host half; this module only
 * talks to same-origin /dsh-wallpaper routes and never persists API keys.
 */
window.__ModuleLoader__.load({
  id: '@mr-cha/dsh-wallpaper',
  factory(require) {
    'use strict';
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useRef, useState } = React;

    const PACKAGE_ID = '@mr-cha/dsh-wallpaper';
    const PANEL_ID = 'dsh-wallpaper';
    const API_BASE = '/dsh-wallpaper';
    const STYLE_ID = 'dsh-wallpaper-runtime';
    const MAX_PROMPT = 1000;
    const MAX_UPLOAD = 20 * 1024 * 1024;
    const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
    const MAX_DIM = 80;
    const MIN_BRIGHTNESS = 20;
    const MAX_BRIGHTNESS = 100;

    // Persisted state keeps the darkening amount (`dim`, 0–80) for compatibility.
    // The UI exposes brightness, where the maximum is the untouched original image.
    function brightnessFromDim(value) {
      const numeric = Number(value);
      const dim = Number.isFinite(numeric) ? Math.min(MAX_DIM, Math.max(0, Math.round(numeric))) : 0;
      return MAX_BRIGHTNESS - dim;
    }

    function dimFromBrightness(value) {
      const numeric = Number(value);
      const brightness = Number.isFinite(numeric)
        ? Math.min(MAX_BRIGHTNESS, Math.max(MIN_BRIGHTNESS, Math.round(numeric)))
        : MAX_BRIGHTNESS;
      return MAX_BRIGHTNESS - brightness;
    }

    // DSH 的面板和侧栏本身带半透明底色。100% 时必须把这些底色也淡出，
    // 否则即使没有暗色遮罩，叠了几层的白色玻璃仍会把原图洗淡。
    // 亮度降低时再平滑增强面板底色，维持文字可读性。
    function surfaceStrength(dim) {
      const numeric = Number(dim);
      return Number.isFinite(numeric) ? Math.min(1, Math.max(0, numeric / MAX_DIM)) : 0;
    }

    const PROMPT_EXAMPLES = [
      '雨后的江南古镇，青石小巷倒映暖色灯火，薄雾与电影感光影',
      '深蓝夜空下的雪山与湖面，极光流动，宁静、通透、超广角',
      '奶油色极简抽象曲线，柔和几何色块与细腻纸纹，留白构图',
    ];

    const SOURCE_LABELS = {
      'ai:builtin': 'AI 生成 · 内置免费',
      'ai:custom': 'AI 生成 · 自定义接口',
      'upload:local': '自定义上传',
    };

    function sourceLabel(wallpaper) {
      if (!wallpaper) return '';
      return SOURCE_LABELS[`${wallpaper.kind}:${wallpaper.source}`] || (wallpaper.kind === 'ai' ? 'AI 生成' : '自定义上传');
    }

    // ───────────────────────────── small SVG glyphs ─────────────────────────────
    function Glyph({ name, size = 18 }) {
      let children;
      switch (name) {
        case 'wallpaper':
          children = [
            h('rect', { key: 'a', x: 3, y: 4, width: 18, height: 16, rx: 3 }),
            h('circle', { key: 'b', cx: 8.2, cy: 9, r: 1.3, fill: 'currentColor', stroke: 'none' }),
            h('path', { key: 'c', d: 'M4.5 17l4.3-4.4 3.2 3.2 2.6-2.6 4.9 4.3' }),
            h('path', { key: 'd', d: 'M14.2 7.2l1.6-1.7 1.6 1.7' }),
          ];
          break;
        case 'sparkles':
          children = [
            h('path', { key: 'a', d: 'M11 3.5l1.7 4.8 4.8 1.7-4.8 1.7L11 16.5l-1.7-4.8L4.5 10l4.8-1.7L11 3.5z' }),
            h('path', { key: 'b', d: 'M18.5 14v4.5 M16.25 16.25h4.5 M5.5 17.5v3 M4 19h3' }),
          ];
          break;
        case 'upload':
          children = [
            h('path', { key: 'a', d: 'M12 16V4 M7.5 8.5L12 4l4.5 4.5 M5 15v4a1 1 0 001 1h12a1 1 0 001-1v-4' }),
          ];
          break;
        case 'sliders':
          children = [
            h('path', { key: 'a', d: 'M4 7h7 M15 7h5 M4 17h3 M11 17h9' }),
            h('circle', { key: 'b', cx: 13, cy: 7, r: 2 }),
            h('circle', { key: 'c', cx: 9, cy: 17, r: 2 }),
          ];
          break;
        case 'reset':
          children = [
            h('path', { key: 'a', d: 'M4 10a8 8 0 1 1 2.3 7.2 M4 4v6h6' }),
          ];
          break;
        case 'close':
          children = [h('path', { key: 'a', d: 'M6 6l12 12 M18 6L6 18' })];
          break;
        case 'check':
          children = [h('path', { key: 'a', d: 'M5 12.5l4.2 4.2L19 7' })];
          break;
        case 'alert':
          children = [
            h('circle', { key: 'a', cx: 12, cy: 12, r: 9 }),
            h('path', { key: 'b', d: 'M12 7.5v5.2 M12 16.4v.2' }),
          ];
          break;
        case 'image':
          children = [
            h('rect', { key: 'a', x: 3, y: 4, width: 18, height: 16, rx: 3 }),
            h('circle', { key: 'b', cx: 8.2, cy: 9, r: 1.3 }),
            h('path', { key: 'c', d: 'M4.5 17l4.3-4.4 3.2 3.2 2.6-2.6 4.9 4.3' }),
          ];
          break;
        case 'arrow':
          children = [h('path', { key: 'a', d: 'M5 12h14 M13 6l6 6-6 6' })];
          break;
        default:
          children = [h('circle', { key: 'a', cx: 12, cy: 12, r: 8 })];
      }
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
      }, children);
    }

    // ───────────────────────────── shared client store ─────────────────────────────
    const listeners = new Set();
    let runtimeActive = false;
    let lifecycle = 0;
    const shared = { state: null, loading: true, error: '', preview: null };

    function emit() {
      for (const listener of Array.from(listeners)) {
        try { listener(); } catch { /* one broken subscriber must not stop the rest */ }
      }
    }

    function useWallpaperStore() {
      const [, force] = useState(0);
      useEffect(() => {
        const listener = () => force((value) => value + 1);
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      }, []);
      return shared;
    }

    async function api(path, options = {}) {
      const { method = 'GET', body } = options;
      const init = { method, credentials: 'same-origin', headers: { accept: 'application/json' } };
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      let response;
      try {
        response = await fetch(`${API_BASE}${path}`, init);
      } catch {
        throw new Error('无法连接壁纸服务，请确认插件已启用并重启 DSH 后重试。');
      }
      let payload = null;
      try { payload = await response.json(); } catch { /* non-JSON gateway errors are handled below */ }
      if (!response.ok || !payload || payload.ok === false) {
        throw new Error(payload?.error || `壁纸服务暂时不可用（HTTP ${response.status}）。`);
      }
      return payload;
    }

    // ───────────────────────────── global theme bridge ─────────────────────────────
    function applyTheme(state) {
      if (!runtimeActive || typeof document === 'undefined' || !document.documentElement) return;
      const html = document.documentElement;
      const wallpaper = state?.wallpaper;
      if (!wallpaper?.filename) {
        html.removeAttribute('data-dsh-wallpaper');
        html.style.removeProperty('--dsh-wallpaper-image');
        html.style.removeProperty('--dsh-wallpaper-fit');
        html.style.removeProperty('--dsh-wallpaper-dim');
        html.style.removeProperty('--dshw-glass-factor');
        return;
      }
      const dim = dimFromBrightness(brightnessFromDim(state.dim));
      html.setAttribute('data-dsh-wallpaper', 'on');
      html.style.setProperty('--dsh-wallpaper-image', `url("${API_BASE}/image/${encodeURIComponent(wallpaper.filename)}")`);
      html.style.setProperty('--dsh-wallpaper-fit', state.fit === 'contain' ? 'contain' : 'cover');
      html.style.setProperty('--dsh-wallpaper-dim', String(dim / 100));
      html.style.setProperty('--dshw-glass-factor', String(surfaceStrength(dim)));
    }

    function clearTheme() {
      if (typeof document === 'undefined') return;
      const html = document.documentElement;
      if (html) {
        html.removeAttribute('data-dsh-wallpaper');
        html.style.removeProperty('--dsh-wallpaper-image');
        html.style.removeProperty('--dsh-wallpaper-fit');
        html.style.removeProperty('--dsh-wallpaper-dim');
        html.style.removeProperty('--dshw-glass-factor');
      }
    }

    function publish(state) {
      shared.state = state;
      shared.error = '';
      shared.preview = null;
      applyTheme(state);
      emit();
    }

    function injectStyles() {
      if (typeof document === 'undefined' || !document.head) return;
      let style = document.getElementById(STYLE_ID);
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        style.setAttribute('data-dsh-wallpaper-styles', '');
        document.head.appendChild(style);
      }
      if (style.textContent !== CSS) style.textContent = CSS;
    }

    async function loadState() {
      const token = lifecycle;
      shared.loading = true;
      shared.error = '';
      emit();
      try {
        const payload = await api('/state');
        if (!runtimeActive || token !== lifecycle) return;
        shared.loading = false;
        publish(payload.state);
      } catch (error) {
        if (!runtimeActive || token !== lifecycle) return;
        shared.loading = false;
        shared.error = String(error?.message || '读取壁纸状态失败。');
        emit();
      }
    }

    function retryLoad() {
      void loadState();
    }

    // ───────────────────────────── UI building blocks ─────────────────────────────
    function Banner({ kind = 'error', children, action }) {
      return h('div', { className: `dshw-banner dshw-banner--${kind}`, role: kind === 'error' ? 'alert' : 'status' },
        h('span', { className: 'dshw-banner-icon' }, h(Glyph, { name: kind === 'success' ? 'check' : kind === 'error' ? 'alert' : 'sparkles', size: 17 })),
        h('span', { className: 'dshw-banner-text' }, children),
        action || null);
    }

    function Spinner({ size = 16 }) {
      return h('span', { className: 'dshw-spinner', style: { width: size, height: size }, 'aria-hidden': 'true' });
    }

    function Segmented({ label, value, options, onChange, disabled }) {
      return h('div', { className: 'dshw-segmented', role: 'radiogroup', 'aria-label': label },
        options.map((option) => h('button', {
          key: option.value,
          type: 'button',
          role: 'radio',
          'aria-checked': value === option.value,
          className: `dshw-segment${value === option.value ? ' is-active' : ''}`,
          disabled,
          onClick: () => onChange(option.value),
        }, option.label)));
    }

    // ───────────────────────────── preview / hero ─────────────────────────────
    function Preview({ state, resetBusy, onReset, resetError }) {
      const wallpaper = state.wallpaper;
      const [imageFailed, setImageFailed] = useState(false);
      useEffect(() => { setImageFailed(false); }, [wallpaper?.filename]);
      const draft = shared.preview;
      const fit = draft ? draft.fit : state.fit === 'contain' ? 'contain' : 'cover';
      const brightness = draft ? draft.brightness : brightnessFromDim(state.dim);
      const dim = dimFromBrightness(brightness) / 100;
      const updated = wallpaper?.updatedAt ? new Date(wallpaper.updatedAt) : null;
      const updatedText = updated && !Number.isNaN(updated.getTime())
        ? updated.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '';
      return h('section', { className: 'dshw-card dshw-preview-card', 'aria-label': '当前壁纸预览' },
        h('div', { className: `dshw-preview${wallpaper ? ' has-wallpaper' : ' is-empty'}` },
          wallpaper && !imageFailed
            ? h('img', {
                className: 'dshw-preview-image',
                src: `${API_BASE}/image/${encodeURIComponent(wallpaper.filename)}`,
                alt: '当前正在使用的壁纸',
                draggable: false,
                style: { objectFit: fit === 'contain' ? 'contain' : 'cover' },
                onError: () => setImageFailed(true),
              })
            : wallpaper
              ? h('div', { className: 'dshw-preview-fallback' }, h(Glyph, { name: 'alert', size: 26 }), h('span', null, '壁纸图片暂时无法读取，请重新上传或生成一张。'))
              : h('div', { className: 'dshw-preview-placeholder', 'aria-hidden': 'true' },
                  h('div', { className: 'dshw-placeholder-orb dshw-placeholder-orb--one' }),
                  h('div', { className: 'dshw-placeholder-orb dshw-placeholder-orb--two' }),
                  h('div', { className: 'dshw-placeholder-content' },
                    h('div', { className: 'dshw-placeholder-icon' }, h(Glyph, { name: 'wallpaper', size: 34 })),
                    h('div', null,
                      h('div', { className: 'dshw-placeholder-title' }, '默认背景'),
                      h('div', { className: 'dshw-placeholder-sub' }, '上传一张图片，或让 AI 为这个工作台创作一张壁纸')))),
          wallpaper && dim > 0 ? h('div', { className: 'dshw-preview-dim', style: { background: `rgba(4, 7, 14, ${dim})` }, 'aria-hidden': 'true' }) : null,
          h('div', { className: 'dshw-preview-top' },
            h('span', { className: 'dshw-preview-chip' }, h('span', { className: `dshw-live-dot${wallpaper ? ' is-on' : ''}` }), wallpaper ? '当前壁纸' : '未设置壁纸'),
            wallpaper ? h('span', { className: 'dshw-preview-chip dshw-preview-chip--soft' }, sourceLabel(wallpaper)) : null),
          wallpaper ? h('div', { className: 'dshw-preview-bottom' },
            h('div', { className: 'dshw-preview-caption' },
              h('strong', null, sourceLabel(wallpaper)),
              h('span', null, `${fit === 'contain' ? '完整展示' : '填充裁切'} · 亮度 ${brightness}%${brightness === MAX_BRIGHTNESS ? ' · 原图' : ''}${updatedText ? ` · 更新于 ${updatedText}` : ''}`)),
            h('button', {
              type: 'button', className: 'dshw-btn dshw-btn--glass', onClick: onReset, disabled: resetBusy,
            }, resetBusy ? h(Spinner, { size: 15 }) : h(Glyph, { name: 'reset', size: 16 }), resetBusy ? '正在恢复…' : '恢复默认')) : null),
        resetError ? h('div', { className: 'dshw-preview-error' }, h(Banner, { kind: 'error' }, resetError)) : null);
    }

    // ───────────────────────────── AI generation ─────────────────────────────
    function AiStudio() {
      const snapshot = useWallpaperStore();
      const state = snapshot.state;
      const ai = state.ai || { provider: 'builtin', baseUrl: '', model: '', hasKey: false };
      const [provider, setProvider] = useState(ai.provider === 'custom' ? 'custom' : 'builtin');
      const [prompt, setPrompt] = useState('');
      const [aspect, setAspect] = useState('landscape');
      const [baseUrl, setBaseUrl] = useState(ai.baseUrl || '');
      const [model, setModel] = useState(ai.model || '');
      const [apiKey, setApiKey] = useState('');
      const [saveKey, setSaveKey] = useState(true);
      const [busy, setBusy] = useState('');
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const mounted = useRef(true);
      const noticeWallpaper = useRef(null);
      useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
      useEffect(() => { if (state.ai?.provider === 'custom' || state.ai?.provider === 'builtin') setProvider(state.ai.provider); }, [state.ai?.provider]);
      useEffect(() => { setBaseUrl(state.ai?.baseUrl || ''); setModel(state.ai?.model || ''); }, [state.ai?.baseUrl, state.ai?.model]);
      useEffect(() => {
        if (notice && noticeWallpaper.current && noticeWallpaper.current !== state.wallpaper?.id) {
          noticeWallpaper.current = null;
          setNotice('');
        }
      }, [notice, state.wallpaper?.id]);

      const hasKey = Boolean(state.ai?.hasKey);
      const promptLength = prompt.length;
      const customMissingKey = provider === 'custom' && !hasKey && !apiKey.trim();
      const customMissingUrl = provider === 'custom' && !baseUrl.trim();
      const customMissingModel = provider === 'custom' && !model.trim();
      const cannotGenerate = Boolean(busy) || !prompt.trim() || customMissingKey || customMissingUrl || customMissingModel;

      const onPromptChange = useCallback((event) => { setPrompt(event.target.value); if (error) setError(''); if (notice) setNotice(''); }, [error, notice]);

      async function generate(event) {
        if (event) event.preventDefault();
        if (busy) return;
        if (!prompt.trim()) { setError('请先描述想要的壁纸画面。'); setNotice(''); return; }
        if (prompt.length > MAX_PROMPT) { setError(`提示词不能超过 ${MAX_PROMPT} 个字符。`); setNotice(''); return; }
        if (provider === 'custom') {
          if (!baseUrl.trim() || !model.trim()) { setError('请填写自定义 API 地址和模型名称。'); setNotice(''); return; }
          if (customMissingKey) { setError('请先填写 API Key，或选择使用内置免费生成。'); setNotice(''); return; }
        }
        setError(''); setNotice(''); setBusy('generate');
        try {
          const body = provider === 'custom'
            ? { provider: 'custom', prompt, aspect, baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim(), saveKey: Boolean(saveKey) }
            : { provider: 'builtin', prompt, aspect };
          const payload = await api('/generate', { method: 'POST', body });
          if (!mounted.current) return;
          publish(payload.state);
          noticeWallpaper.current = payload.state.wallpaper?.id || null;
          setNotice(provider === 'custom' ? '新壁纸已生成并应用。' : '新壁纸已生成并应用，祝你用得愉快。');
          if (provider === 'custom') setApiKey('');
        } catch (err) {
          if (mounted.current) setError(String(err?.message || '生成失败，请稍后重试。'));
        } finally {
          if (mounted.current) setBusy('');
        }
      }

      async function saveConfig() {
        if (busy) return;
        setError(''); setNotice('');
        if (!baseUrl.trim() || !model.trim()) { setError('请填写自定义 API 地址和模型名称。'); return; }
        setBusy('save');
        try {
          const payload = await api('/ai-config', { method: 'POST', body: { baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim(), saveKey: Boolean(saveKey) } });
          if (!mounted.current) return;
          publish(payload.state);
          noticeWallpaper.current = null;
          const keyWasEntered = Boolean(apiKey.trim());
          if (keyWasEntered && saveKey) setNotice('接口设置已保存，API Key 已存入 DSH 凭据库。');
          else if (keyWasEntered) setNotice('接口设置已保存；API Key 未写入凭据库。');
          else if (payload.state.ai?.hasKey) setNotice('接口设置已保存，将继续使用凭据库中的 Key。');
          else setNotice('接口设置已保存。');
          if (keyWasEntered) setApiKey('');
        } catch (err) {
          if (mounted.current) setError(String(err?.message || '保存失败，请稍后重试。'));
        } finally {
          if (mounted.current) setBusy('');
        }
      }

      async function clearKey() {
        if (busy) return;
        setError(''); setNotice(''); setBusy('clear');
        try {
          const payload = await api('/ai-config/clear-key', { method: 'POST' });
          if (!mounted.current) return;
          publish(payload.state);
          noticeWallpaper.current = null;
          setApiKey('');
          setNotice('已清除保存的 API Key。');
        } catch (err) {
          if (mounted.current) setError(String(err?.message || '清除失败，请稍后重试。'));
        } finally {
          if (mounted.current) setBusy('');
        }
      }

      return h('section', { className: 'dshw-card dshw-card--ai', 'aria-labelledby': 'dshw-ai-title' },
        h('div', { className: 'dshw-card-head' },
          h('div', { className: 'dshw-card-title-wrap' },
            h('div', { className: 'dshw-card-icon dshw-card-icon--violet' }, h(Glyph, { name: 'sparkles', size: 20 })),
            h('div', null,
              h('h2', { id: 'dshw-ai-title', className: 'dshw-card-title' }, 'AI 创作壁纸'),
              h('p', { className: 'dshw-card-sub' }, '写下一段画面描述，生成后会自动设为当前壁纸。'))),
          h('span', { className: 'dshw-pill dshw-pill--privacy' }, '密钥仅保存在本机')),
        h('form', { className: 'dshw-form', onSubmit: generate, noValidate: true },
          h('div', { className: 'dshw-field' },
            h('span', { className: 'dshw-field-label' }, '生成方式'),
            h(Segmented, {
              label: '生成方式', value: provider, onChange: (value) => { setProvider(value); setError(''); setNotice(''); }, disabled: Boolean(busy),
              options: [
                { value: 'builtin', label: '内置免费' },
                { value: 'custom', label: '自定义接口' },
              ],
            }),
            provider === 'builtin'
              ? h('p', { className: 'dshw-hint' }, '内置模式使用 Pollinations 公共生成服务，无需 API Key。免费额度每 45 秒限 1 张，首次生成可能需要等待数十秒。')
              : h('p', { className: 'dshw-hint' }, '兼容 OpenAI Images API（POST /images/generations），支持返回 b64_json 或图片 URL。')),
          provider === 'custom' ? h('div', { className: 'dshw-custom-panel' },
            h('div', { className: 'dshw-field-row' },
              h('label', { className: 'dshw-field dshw-field--grow', htmlFor: 'dshw-base-url' },
                h('span', { className: 'dshw-field-label' }, 'API 地址'),
                h('input', { id: 'dshw-base-url', className: 'dshw-input', type: 'url', inputMode: 'url', spellCheck: false, autoComplete: 'off', placeholder: 'https://api.openai.com/v1', value: baseUrl, disabled: Boolean(busy), onChange: (event) => setBaseUrl(event.target.value) })),
              h('label', { className: 'dshw-field dshw-field--model', htmlFor: 'dshw-model' },
                h('span', { className: 'dshw-field-label' }, '模型'),
                h('input', { id: 'dshw-model', className: 'dshw-input', type: 'text', spellCheck: false, autoComplete: 'off', placeholder: 'gpt-image-1', value: model, disabled: Boolean(busy), onChange: (event) => setModel(event.target.value) }))),
            h('label', { className: 'dshw-field', htmlFor: 'dshw-api-key' },
              h('span', { className: 'dshw-field-label' }, 'API Key',
                hasKey ? h('span', { className: 'dshw-key-state' }, h('span', { className: 'dshw-live-dot is-on' }), '已安全保存') : null),
              h('input', { id: 'dshw-api-key', className: 'dshw-input', type: 'password', autoComplete: 'new-password', spellCheck: false, placeholder: hasKey ? '留空沿用已保存的 Key' : '输入 API Key', value: apiKey, disabled: Boolean(busy), onChange: (event) => setApiKey(event.target.value) })),
            h('div', { className: 'dshw-custom-actions' },
              h('label', { className: 'dshw-check' },
                h('input', { type: 'checkbox', checked: saveKey, disabled: Boolean(busy), onChange: (event) => setSaveKey(event.target.checked) }),
                h('span', null, '保存到 DSH 凭据库')),
              h('div', { className: 'dshw-custom-buttons' },
                hasKey ? h('button', { type: 'button', className: 'dshw-btn dshw-btn--text-danger', disabled: Boolean(busy), onClick: clearKey }, busy === 'clear' ? '正在清除…' : '清除已保存的 Key') : null,
                h('button', { type: 'button', className: 'dshw-btn dshw-btn--secondary dshw-btn--small', disabled: Boolean(busy), onClick: saveConfig }, busy === 'save' ? h(Spinner, { size: 14 }) : null, busy === 'save' ? '保存中…' : '保存接口设置')))) : null,
          h('div', { className: 'dshw-field' },
            h('div', { className: 'dshw-field-label-row' },
              h('label', { className: 'dshw-field-label', htmlFor: 'dshw-prompt' }, '画面描述'),
              h('span', { className: `dshw-count${promptLength > MAX_PROMPT ? ' is-over' : ''}` }, `${promptLength} / ${MAX_PROMPT}`)),
            h('textarea', {
              id: 'dshw-prompt', className: 'dshw-textarea', rows: 5, maxLength: MAX_PROMPT, spellCheck: false,
              placeholder: '例如：清晨的山间云海，第一缕阳光穿过松林，雾气流动，电影级光影，宁静而有层次……',
              value: prompt, disabled: Boolean(busy), onChange: onPromptChange,
            }),
            h('div', { className: 'dshw-examples', 'aria-label': '提示词灵感' },
              h('span', { className: 'dshw-examples-label' }, '灵感'),
              PROMPT_EXAMPLES.map((example, index) => h('button', {
                key: index, type: 'button', className: 'dshw-example', title: example, disabled: Boolean(busy),
                onClick: () => { setPrompt(example); setError(''); setNotice(''); },
              }, `灵感 ${index + 1}`)))),
          h('div', { className: 'dshw-generate-row' },
            h('div', { className: 'dshw-aspect-wrap' },
              h('span', { className: 'dshw-field-label' }, '画面比例'),
              h(Segmented, {
                label: '画面比例', value: aspect, onChange: setAspect, disabled: Boolean(busy),
                options: [
                  { value: 'landscape', label: '16:9 横屏' },
                  { value: 'square', label: '1:1 方形' },
                  { value: 'portrait', label: '9:16 竖屏' },
                ],
              })),
            h('button', { type: 'submit', className: 'dshw-btn dshw-btn--primary dshw-generate', disabled: cannotGenerate },
              busy === 'generate' ? h(Spinner, { size: 17 }) : h(Glyph, { name: 'sparkles', size: 18 }),
              busy === 'generate' ? '正在创作，请稍候…' : '生成壁纸'))),
        error ? h('div', { className: 'dshw-card-message' }, h(Banner, { kind: 'error' }, error)) : null,
        notice ? h('div', { className: 'dshw-card-message' }, h(Banner, { kind: 'success' }, notice)) : null,
        busy === 'generate' ? h('p', { className: 'dshw-generating-note', role: 'status' }, '生成通常需要 10–60 秒，请保持页面打开。完成后会自动应用新壁纸。') : null);
    }

    // ───────────────────────────── upload ─────────────────────────────
    function UploadCard() {
      const [busy, setBusy] = useState(false);
      const [dragging, setDragging] = useState(false);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const inputRef = useRef(null);
      const mounted = useRef(true);
      const uploadedWallpaper = useRef(null);
      const snapshot = useWallpaperStore();
      useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
      useEffect(() => {
        if (notice && uploadedWallpaper.current !== snapshot.state.wallpaper?.id) {
          uploadedWallpaper.current = null;
          setNotice('');
        }
      }, [notice, snapshot.state.wallpaper?.id]);

      const openPicker = useCallback(() => { if (!busy) inputRef.current?.click(); }, [busy]);

      const uploadFile = useCallback(async (file) => {
        if (!file || busy) return;
        setError(''); setNotice('');
        if (!ACCEPTED.includes(file.type)) { setError('仅支持 PNG、JPG 或 WebP 图片。'); return; }
        if (file.size > MAX_UPLOAD) { setError('图片不能超过 20 MiB，请压缩后再上传。'); return; }
        if (file.size === 0) { setError('图片文件为空，请选择其他图片。'); return; }
        setBusy(true);
        try {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('读取图片失败，请重试。'));
            reader.readAsDataURL(file);
          });
          const payload = await api('/upload', { method: 'POST', body: { dataUrl, filename: file.name } });
          if (!mounted.current) return;
          publish(payload.state);
          uploadedWallpaper.current = payload.state.wallpaper?.id || null;
          setNotice('壁纸已更换，并应用到整个界面。');
        } catch (err) {
          if (mounted.current) setError(String(err?.message || '上传失败，请重试。'));
        } finally {
          if (mounted.current) { setBusy(false); if (inputRef.current) inputRef.current.value = ''; }
        }
      }, [busy]);

      const onDrop = useCallback((event) => {
        event.preventDefault(); event.stopPropagation(); setDragging(false);
        const file = event.dataTransfer?.files?.[0];
        if (file) void uploadFile(file);
      }, [uploadFile]);

      return h('section', { className: 'dshw-card', 'aria-labelledby': 'dshw-upload-title' },
        h('div', { className: 'dshw-card-head' },
          h('div', { className: 'dshw-card-title-wrap' },
            h('div', { className: 'dshw-card-icon dshw-card-icon--blue' }, h(Glyph, { name: 'upload', size: 20 })),
            h('div', null,
              h('h2', { id: 'dshw-upload-title', className: 'dshw-card-title' }, '上传自己的壁纸'),
              h('p', { className: 'dshw-card-sub' }, '使用喜欢的照片或插画，文件只保存在这台电脑。')))),
        h('input', { ref: inputRef, id: 'dshw-file', className: 'dshw-visually-hidden', type: 'file', accept: 'image/png,image/jpeg,image/webp', disabled: busy, onChange: (event) => { const file = event.target.files?.[0]; if (file) void uploadFile(file); } }),
        h('div', {
          className: `dshw-drop${dragging ? ' is-dragging' : ''}${busy ? ' is-busy' : ''}`,
          role: 'button', tabIndex: busy ? -1 : 0, 'aria-disabled': busy, 'aria-label': '选择或拖入壁纸图片',
          onClick: openPicker,
          onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openPicker(); } },
          onDragEnter: (event) => { event.preventDefault(); if (!busy) setDragging(true); },
          onDragOver: (event) => { event.preventDefault(); if (!busy) setDragging(true); },
          onDragLeave: (event) => { event.preventDefault(); setDragging(false); },
          onDrop,
        },
          h('div', { className: 'dshw-drop-icon' }, busy ? h(Spinner, { size: 24 }) : h(Glyph, { name: 'image', size: 26 })),
          h('div', { className: 'dshw-drop-title' }, busy ? '正在上传并应用…' : dragging ? '松开鼠标，应用这张图片' : '拖放图片到这里，或点击选择'),
          h('div', { className: 'dshw-drop-sub' }, '支持 PNG、JPG、WebP · 最大 20 MiB'),
          h('div', { className: 'dshw-drop-formats', 'aria-hidden': 'true' }, h('span', null, 'PNG'), h('span', null, 'JPG'), h('span', null, 'WebP'))),
        error ? h('div', { className: 'dshw-card-message' }, h(Banner, { kind: 'error' }, error)) : null,
        notice ? h('div', { className: 'dshw-card-message' }, h(Banner, { kind: 'success' }, notice)) : null);
    }

    // ───────────────────────────── display settings ─────────────────────────────
    function DisplayCard() {
      const snapshot = useWallpaperStore();
      const state = snapshot.state;
      const [fit, setFit] = useState(state.fit === 'contain' ? 'contain' : 'cover');
      const [brightness, setBrightness] = useState(() => brightnessFromDim(state.dim));
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const mounted = useRef(true);
      useEffect(() => {
        mounted.current = true;
        return () => {
          mounted.current = false;
          if (shared.preview) {
            shared.preview = null;
            emit();
          }
        };
      }, []);
      useEffect(() => { setFit(snapshot.state.fit === 'contain' ? 'contain' : 'cover'); setBrightness(brightnessFromDim(snapshot.state.dim)); }, [snapshot.state.fit, snapshot.state.dim]);

      function previewDraft(nextFit, nextBrightness) {
        shared.preview = { fit: nextFit, brightness: nextBrightness };
        emit();
      }

      async function applyDisplay() {
        if (busy) return;
        setBusy(true); setError(''); setNotice('');
        try {
          const payload = await api('/display', { method: 'POST', body: { fit, dim: dimFromBrightness(brightness) } });
          if (!mounted.current) return;
          publish(payload.state);
          setNotice('显示设置已应用。');
        } catch (err) {
          if (mounted.current) setError(String(err?.message || '应用失败，请稍后重试。'));
        } finally {
          if (mounted.current) setBusy(false);
        }
      }

      const dirty = fit !== state.fit || dimFromBrightness(brightness) !== Number(state.dim);
      return h('section', { className: 'dshw-card', 'aria-labelledby': 'dshw-display-title' },
        h('div', { className: 'dshw-card-head' },
          h('div', { className: 'dshw-card-title-wrap' },
            h('div', { className: 'dshw-card-icon dshw-card-icon--teal' }, h(Glyph, { name: 'sliders', size: 20 })),
            h('div', null,
              h('h2', { id: 'dshw-display-title', className: 'dshw-card-title' }, '显示效果'),
              h('p', { className: 'dshw-card-sub' }, '调整壁纸的铺放方式与明暗，让文字更清晰。')))),
        h('div', { className: 'dshw-form' },
          h('div', { className: 'dshw-field' },
            h('span', { className: 'dshw-field-label' }, '铺放方式'),
            h(Segmented, {
              label: '铺放方式', value: fit, onChange: (value) => { setFit(value); setNotice(''); previewDraft(value, brightness); }, disabled: busy,
              options: [
                { value: 'cover', label: '填充裁切' },
                { value: 'contain', label: '完整展示' },
              ],
            }),
            h('p', { className: 'dshw-hint' }, fit === 'cover' ? '填满整个窗口，超出部分会按比例裁切。' : '完整显示整张图片，空余区域使用深色衬底。')),
          h('div', { className: 'dshw-field' },
            h('div', { className: 'dshw-field-label-row' },
              h('label', { className: 'dshw-field-label', htmlFor: 'dshw-brightness' }, '壁纸亮度'),
              h('span', { className: 'dshw-brightness-value' }, `${brightness}%`)),
            h('input', { id: 'dshw-brightness', className: 'dshw-range', type: 'range', min: MIN_BRIGHTNESS, max: MAX_BRIGHTNESS, step: 1, value: brightness, disabled: busy, 'aria-valuetext': `${brightness}%`, onChange: (event) => { const value = Number(event.target.value); setBrightness(value); setNotice(''); previewDraft(fit, value); } }),
            h('div', { className: 'dshw-range-scale', 'aria-hidden': 'true' }, h('span', null, '更暗'), h('span', null, '原图')),
            h('p', { className: 'dshw-hint' }, '默认 100% 显示原图；往左拖会叠加暗色，20% 时最暗。')),
          h('button', { type: 'button', className: 'dshw-btn dshw-btn--secondary dshw-apply', disabled: busy || !dirty, onClick: applyDisplay },
            busy ? h(Spinner, { size: 15 }) : h(Glyph, { name: 'check', size: 16 }), busy ? '正在应用…' : dirty ? '应用显示设置' : '设置已应用')),
        error ? h('div', { className: 'dshw-card-message' }, h(Banner, { kind: 'error' }, error)) : null,
        notice ? h('div', { className: 'dshw-card-message' }, h(Banner, { kind: 'success' }, notice)) : null);
    }

    // ───────────────────────────── wallpaper page ─────────────────────────────
    function WallpaperPage() {
      const snapshot = useWallpaperStore();
      const state = snapshot.state;
      const [resetBusy, setResetBusy] = useState(false);
      const [resetError, setResetError] = useState('');
      const mounted = useRef(true);
      useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

      async function resetWallpaper() {
        if (resetBusy || !state?.wallpaper) return;
        const confirmed = typeof window === 'undefined' || typeof window.confirm !== 'function' || window.confirm('确定恢复默认背景吗？当前壁纸将从本机移除。');
        if (!confirmed) return;
        setResetError(''); setResetBusy(true);
        try {
          const payload = await api('/reset', { method: 'POST' });
          if (mounted.current) publish(payload.state);
        } catch (err) {
          if (mounted.current) setResetError(String(err?.message || '恢复默认背景失败，请稍后重试。'));
        } finally {
          if (mounted.current) setResetBusy(false);
        }
      }

      const hasWallpaper = Boolean(state?.wallpaper);
      return h('div', { className: 'dshw-page', 'data-dsh-wallpaper-page': '' },
        h('div', { className: 'dshw-shell' },
          h('header', { className: 'dshw-header' },
            h('div', null,
              h('div', { className: 'dshw-eyebrow' }, h('span', { className: 'dshw-eyebrow-mark' }, h(Glyph, { name: 'sparkles', size: 13 })), 'WALLPAPER STUDIO'),
              h('h1', { className: 'dshw-title' }, '给工作台，换一幅风景'),
              h('p', { className: 'dshw-subtitle' }, '上传喜欢的图片，或用一句话让 AI 创作专属壁纸。它会铺在整个 DSH 界面背后，并记住你的选择。')),
            h('div', { className: `dshw-status${hasWallpaper ? ' is-on' : ''}`, role: 'status' },
              h('span', { className: 'dshw-status-dot' }),
              h('div', null,
                h('strong', null, snapshot.loading && !state ? '正在读取…' : hasWallpaper ? '壁纸已启用' : '当前为默认背景'),
                h('span', null, hasWallpaper ? sourceLabel(state.wallpaper) : '从下方选择一种方式开始')))),
          snapshot.loading && !state
            ? h('div', { className: 'dshw-card dshw-state-card', role: 'status' }, h(Spinner, { size: 26 }), h('strong', null, '正在读取壁纸设置…'), h('span', null, '马上就好'))
            : !state
              ? h('div', { className: 'dshw-card dshw-state-card dshw-state-card--error', role: 'alert' },
                  h('div', { className: 'dshw-state-icon' }, h(Glyph, { name: 'alert', size: 28 })),
                  h('strong', null, '暂时无法读取壁纸设置'), h('span', null, snapshot.error || '请确认插件已启用后重试。'),
                  h('button', { type: 'button', className: 'dshw-btn dshw-btn--primary', onClick: retryLoad }, h(Glyph, { name: 'reset', size: 16 }), '重新加载'))
              : h(React.Fragment, null,
                  h(Preview, { state, resetBusy, onReset: resetWallpaper, resetError }),
                  h('div', { className: 'dshw-grid' },
                    h('div', { className: 'dshw-col dshw-col--main' }, h(AiStudio)),
                    h('div', { className: 'dshw-col dshw-col--side' }, h(UploadCard), h(DisplayCard))),
                  h('footer', { className: 'dshw-footer' },
                    h(Glyph, { name: 'wallpaper', size: 14 }),
                    h('span', null, '壁纸与设置保存在本机 DSH 数据目录；生成图片由相应服务提供。')))),
        null);
    }

    // ───────────────────────────── plugin entry ─────────────────────────────
    const inject = ['slots'];

    function apply(ctx) {
      const token = ++lifecycle;
      runtimeActive = true;
      ctx.effect(() => {
        injectStyles();
        void loadState();
        return () => {
          if (token === lifecycle) {
            runtimeActive = false;
            clearTheme();
            const style = typeof document !== 'undefined' ? document.getElementById(STYLE_ID) : null;
            if (style) style.remove();
          }
        };
      }, 'dsh-wallpaper: runtime and styles');

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
      }, WallpaperPage));

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 30,
        label: () => '壁纸',
      }, ({ size }) => h('span', { className: 'dshw-nav-icon' }, h(Glyph, { name: 'wallpaper', size: size || 20 }))));
    }

    // ───────────────────────────── styles ─────────────────────────────
    const CSS = `
/* ── Global wallpaper layer: only active while a wallpaper exists ───────── */
html[data-dsh-wallpaper="on"] {
  background-color: #10131a;
  background-image: linear-gradient(rgba(4, 7, 14, var(--dsh-wallpaper-dim, 0)), rgba(4, 7, 14, var(--dsh-wallpaper-dim, 0))), var(--dsh-wallpaper-image);
  background-size: 100% 100%, var(--dsh-wallpaper-fit, cover);
  background-position: center, center;
  background-repeat: no-repeat, no-repeat;
  background-attachment: fixed, fixed;
}
html[data-dsh-wallpaper="on"] body {
  background: transparent !important;
  /* 全屏底色与侧栏不再叠多层白色；外层透明，磨砂只画在三块内容面板上。 */
  --dsw-alias-bg-base: transparent !important;
  --dsw-alias-bg-layer-1: transparent !important;
  --dsw-alias-bg-layer-2: rgba(255, 255, 255, 0.82) !important;
  --dsw-alias-bg-layer-3: rgba(255, 255, 255, 0.92) !important;
  --dsw-alias-bg-overlay: rgba(245, 247, 250, 0.95) !important;
  --dsw-alias-bg-module-platform: transparent !important;
  --dsw-specific-sidebar-fill: transparent !important;
  --dsw-specific-input-major: rgba(252, 253, 255, 0.9) !important;
  --dsw-specific-selector: rgba(225, 236, 252, 0.94) !important;
  /* 壁纸上方的文字、气泡和描边使用更明确的对比度；只调整可读性，不改动壁纸本身。 */
  --dsw-alias-label-primary: #0b1730 !important;
  --dsw-alias-label-secondary: #2f405a !important;
  --dsw-alias-label-tertiary: #42556f !important;
  --dsw-alias-label-caption: #52657f !important;
  --dsw-alias-border-l2: rgba(24, 45, 82, 0.24) !important;
  --dsw-alias-border-l3: rgba(24, 45, 82, 0.3) !important;
  --dsw-alias-border-l4: rgba(24, 45, 82, 0.38) !important;
  --dsw-alias-interactive-bg-hover: rgba(35, 76, 146, 0.13) !important;
  --dsw-specific-bubble: rgba(213, 232, 255, 0.96) !important;
}
html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] {
  --dsw-alias-bg-base: transparent !important;
  --dsw-alias-bg-layer-1: transparent !important;
  --dsw-alias-bg-layer-2: rgba(40, 41, 45, 0.86) !important;
  --dsw-alias-bg-layer-3: rgba(49, 50, 54, 0.92) !important;
  --dsw-alias-bg-overlay: rgba(53, 54, 56, 0.95) !important;
  --dsw-alias-bg-module-platform: transparent !important;
  --dsw-specific-sidebar-fill: transparent !important;
  --dsw-specific-input-major: rgba(27, 32, 44, 0.92) !important;
  --dsw-specific-selector: rgba(63, 74, 95, 0.96) !important;
  --dsw-alias-label-primary: #f7f9ff !important;
  --dsw-alias-label-secondary: #d6e1f2 !important;
  --dsw-alias-label-tertiary: #b6c6df !important;
  --dsw-alias-label-caption: #9bafce !important;
  --dsw-alias-border-l2: rgba(208, 226, 255, 0.22) !important;
  --dsw-alias-border-l3: rgba(208, 226, 255, 0.28) !important;
  --dsw-alias-border-l4: rgba(208, 226, 255, 0.36) !important;
  --dsw-alias-interactive-bg-hover: rgba(155, 191, 255, 0.17) !important;
  --dsw-specific-bubble: rgba(40, 58, 92, 0.96) !important;
}
/* 保持原图清晰：外壳透明，三块正文面板使用可见的纯色半透明背板，并用零模糊的
   1px 内描边划清侧栏、对话区与右侧栏。全程不使用 backdrop-filter 或 filter，
   不模糊、不变色壁纸像素。100% 时仍能透出壁纸；调低亮度时背板增厚保证阅读。 */
html[data-dsh-wallpaper="on"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) {
  background: transparent !important;
}
html[data-dsh-wallpaper="on"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) > div:has(+ div + [data-rightbar-col]) {
  background: rgba(240, 246, 255, calc(0.56 + 0.32 * var(--dshw-glass-factor, 0))) !important;
  box-shadow: inset -1px 0 0 rgba(24, 43, 76, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.78), inset 0 -1px 0 rgba(24, 43, 76, 0.12) !important;
}
html[data-dsh-wallpaper="on"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) > div:has(+ [data-rightbar-col]) {
  background: rgba(250, 252, 255, calc(0.44 + 0.38 * var(--dshw-glass-factor, 0))) !important;
  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.55), inset -1px 0 0 rgba(24, 43, 76, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.78), inset 0 -1px 0 rgba(24, 43, 76, 0.12) !important;
}
html[data-dsh-wallpaper="on"] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) > [data-rightbar-col] {
  background: rgba(244, 248, 255, calc(0.48 + 0.36 * var(--dshw-glass-factor, 0))) !important;
  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.78), inset 0 -1px 0 rgba(24, 43, 76, 0.12) !important;
}
html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) > div:has(+ div + [data-rightbar-col]) {
  background: rgba(17, 24, 36, calc(0.6 + 0.28 * var(--dshw-glass-factor, 0))) !important;
  box-shadow: inset -1px 0 0 rgba(220, 234, 255, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 -1px 0 rgba(0, 0, 0, 0.4) !important;
}
html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) > div:has(+ [data-rightbar-col]) {
  background: rgba(15, 22, 34, calc(0.62 + 0.27 * var(--dshw-glass-factor, 0))) !important;
  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.13), inset -1px 0 0 rgba(220, 234, 255, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 -1px 0 rgba(0, 0, 0, 0.4) !important;
}
html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] div:has(> [data-shell-bottom]):has(> [data-shell-overlay]) > [data-rightbar-col] {
  background: rgba(17, 24, 36, calc(0.64 + 0.26 * var(--dshw-glass-factor, 0))) !important;
  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.13), inset 0 1px 0 rgba(255, 255, 255, 0.1), inset 0 -1px 0 rgba(0, 0, 0, 0.4) !important;
}
/* 输入框和工具栏使用独立的实色半透明底、清晰描边与高对比文字；聚焦时强化边界。 */
html[data-dsh-wallpaper="on"] [data-composer-card] {
  background: rgba(252, 253, 255, 0.92) !important;
  border: 1px solid rgba(24, 45, 82, 0.38) !important;
  box-shadow: 0 8px 24px rgba(15, 30, 62, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.92) !important;
}
html[data-dsh-wallpaper="on"] [data-composer-card]:focus-within {
  border-color: rgba(39, 103, 224, 0.76) !important;
  box-shadow: 0 0 0 2px rgba(39, 103, 224, 0.2), 0 10px 28px rgba(15, 30, 62, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.94) !important;
}
html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] [data-composer-card] {
  background: rgba(25, 31, 44, 0.94) !important;
  border-color: rgba(196, 218, 255, 0.34) !important;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.12) !important;
}
html[data-dsh-wallpaper="on"] body[data-ds-dark-theme] [data-composer-card]:focus-within {
  border-color: rgba(128, 175, 255, 0.84) !important;
  box-shadow: 0 0 0 2px rgba(115, 165, 255, 0.25), 0 12px 30px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
}
html[data-dsh-wallpaper="on"] #root,
html[data-dsh-wallpaper="on"] body > div {
  background-color: transparent !important;
}

/* ── Page shell and tokens ──────────────────────────────────────────────── */
.dshw-page {
  --dshw-accent: #4f7cff;
  --dshw-accent-strong: #3f6af0;
  --dshw-accent-soft: color-mix(in srgb, #4f7cff 12%, transparent);
  --dshw-text: var(--dsw-alias-label-primary, #1a1c22);
  --dshw-text-2: var(--dsw-alias-label-secondary, #555c69);
  --dshw-text-3: var(--dsw-alias-label-tertiary, #7b8493);
  --dshw-border: var(--dsw-alias-border-l3, rgba(127, 136, 153, 0.26));
  /* 工作台自己的表面不随 DSH 外壳的玻璃强度归零，否则原图变亮后卡片文字会失去底色。 */
  --dshw-surface: rgba(255, 255, 255, 0.82);
  --dshw-surface-solid: rgba(255, 255, 255, 0.96);
  --dshw-field: rgba(255, 255, 255, 0.72);
  --dshw-danger: #d64545;
  --dshw-success: #17865b;
  --dshw-radius: 20px;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  overflow: auto;
  color: var(--dshw-text);
  background: transparent;
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 14px;
  line-height: 1.55;
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--dshw-text-3) 45%, transparent) transparent;
}
body[data-ds-dark-theme] .dshw-page {
  --dshw-surface: rgba(32, 33, 38, 0.84);
  --dshw-surface-solid: rgba(46, 47, 53, 0.96);
  --dshw-field: rgba(22, 23, 27, 0.72);
}
.dshw-page[data-dsh-wallpaper-page] { position: relative; }
body > .dshw-page { height: 100%; }
.dshw-page *, .dshw-page *::before, .dshw-page *::after { box-sizing: border-box; }
.dshw-page button, .dshw-page input, .dshw-page textarea { font: inherit; color: inherit; }
.dshw-page button { -webkit-tap-highlight-color: transparent; }
.dshw-page button:focus-visible,
.dshw-page input:focus-visible,
.dshw-page textarea:focus-visible,
.dshw-page [role="button"]:focus-visible { outline: 2px solid var(--dshw-accent); outline-offset: 2px; }
.dshw-shell { width: 100%; max-width: 1160px; margin: 0 auto; padding: 30px 32px 36px; }
.dshw-nav-icon { display: inline-flex; align-items: center; justify-content: center; }

/* ── Header ─────────────────────────────────────────────────────────────── */
.dshw-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 22px; }
.dshw-eyebrow { display: inline-flex; align-items: center; gap: 7px; color: var(--dshw-accent); font-size: 11px; line-height: 1; font-weight: 700; letter-spacing: 0.15em; margin-bottom: 11px; }
.dshw-eyebrow-mark { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 7px; background: var(--dshw-accent-soft); }
.dshw-title { margin: 0; font-size: clamp(25px, 3vw, 34px); line-height: 1.22; letter-spacing: -0.035em; font-weight: 700; color: var(--dshw-text); }
.dshw-subtitle { margin: 9px 0 0; max-width: 680px; color: var(--dshw-text-2); font-size: 14px; line-height: 1.7; }
.dshw-status { flex: none; display: flex; align-items: center; gap: 11px; min-width: 158px; padding: 11px 15px; border: 1px solid var(--dshw-border); border-radius: 15px; background: var(--dshw-surface); box-shadow: 0 8px 26px rgba(18, 32, 68, 0.06); }
.dshw-status-dot { width: 9px; height: 9px; flex: none; border-radius: 50%; background: var(--dshw-text-3); box-shadow: 0 0 0 4px color-mix(in srgb, var(--dshw-text-3) 16%, transparent); }
.dshw-status.is-on .dshw-status-dot { background: #26b47a; box-shadow: 0 0 0 4px rgba(38, 180, 122, 0.16); }
.dshw-status strong, .dshw-status span { display: block; }
.dshw-status strong { font-size: 13px; line-height: 1.45; font-weight: 600; color: var(--dshw-text); }
.dshw-status div > span { font-size: 11.5px; color: var(--dshw-text-3); line-height: 1.45; max-width: 172px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ── Cards and preview ──────────────────────────────────────────────────── */
.dshw-card { border: 1px solid var(--dshw-border); border-radius: var(--dshw-radius); background: var(--dshw-surface); box-shadow: 0 16px 42px rgba(18, 32, 68, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.26); }
.dshw-preview-card { padding: 9px; margin-bottom: 22px; overflow: hidden; }
.dshw-preview { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; height: clamp(230px, 31vw, 390px); border-radius: 14px; overflow: hidden; background: #10131a; isolation: isolate; }
.dshw-preview-image { position: absolute; inset: 0; z-index: 0; width: 100%; height: 100%; display: block; user-select: none; }
.dshw-preview-dim { position: absolute; inset: 0; z-index: 1; pointer-events: none; }
.dshw-preview-top { position: absolute; z-index: 3; top: 16px; left: 16px; right: 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px; pointer-events: none; }
.dshw-preview-chip { display: inline-flex; align-items: center; gap: 7px; max-width: 100%; padding: 6px 11px; border: 1px solid rgba(255, 255, 255, 0.20); border-radius: 999px; background: rgba(12, 17, 28, 0.64); color: #fff; font-size: 12px; line-height: 1.3; font-weight: 600; letter-spacing: 0.01em; }
.dshw-preview-chip--soft { color: rgba(255, 255, 255, 0.9); font-weight: 500; }
.dshw-live-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: #ffb454; box-shadow: 0 0 0 3px rgba(255, 180, 84, 0.18); }
.dshw-live-dot.is-on { background: #4fe0a1; box-shadow: 0 0 0 3px rgba(79, 224, 161, 0.18); }
.dshw-preview-bottom { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; display: flex; align-items: flex-end; justify-content: space-between; gap: 18px; padding: 46px 18px 16px; background: linear-gradient(to top, rgba(4, 7, 14, 0.70), rgba(4, 7, 14, 0)); }
.dshw-preview-caption { min-width: 0; color: #fff; text-shadow: 0 1px 8px rgba(0, 0, 0, 0.28); }
.dshw-preview-caption strong, .dshw-preview-caption span { display: block; }
.dshw-preview-caption strong { font-size: 15px; font-weight: 600; line-height: 1.45; }
.dshw-preview-caption span { margin-top: 2px; font-size: 12px; color: rgba(255, 255, 255, 0.74); }
.dshw-preview-placeholder { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background: linear-gradient(135deg, #121b40 0%, #1f3275 38%, #4a4c9d 68%, #213e78 100%); }
.dshw-placeholder-orb { position: absolute; border-radius: 50%; filter: blur(4px); opacity: 0.8; }
.dshw-placeholder-orb--one { width: 320px; height: 320px; top: -150px; right: 8%; background: radial-gradient(circle at 35% 35%, #8eaeff, #536de0 48%, rgba(68, 89, 206, 0) 72%); }
.dshw-placeholder-orb--two { width: 300px; height: 300px; bottom: -180px; left: 12%; background: radial-gradient(circle at 50% 40%, #52d6e8, #337cc0 46%, rgba(42, 100, 183, 0) 72%); }
.dshw-placeholder-content { position: relative; z-index: 1; display: flex; align-items: center; gap: 18px; padding: 24px 30px; max-width: 82%; border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 20px; background: rgba(17, 26, 63, 0.54); color: #fff; }
.dshw-placeholder-icon { display: flex; align-items: center; justify-content: center; flex: none; width: 68px; height: 68px; border-radius: 19px; background: rgba(255, 255, 255, 0.12); color: #d8e4ff; }
.dshw-placeholder-title { font-size: 21px; font-weight: 650; line-height: 1.3; letter-spacing: -0.01em; }
.dshw-placeholder-sub { margin-top: 5px; color: rgba(232, 239, 255, 0.76); font-size: 13px; line-height: 1.6; }
.dshw-preview-fallback { position: relative; z-index: 2; display: flex; flex-direction: column; align-items: center; gap: 10px; max-width: 360px; padding: 24px; color: rgba(255, 255, 255, 0.86); text-align: center; font-size: 13px; }
.dshw-preview-error { padding: 8px 4px 2px; }

/* ── Banners and buttons ────────────────────────────────────────────────── */
.dshw-banner { display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; border-radius: 11px; font-size: 12.5px; line-height: 1.55; border: 1px solid transparent; }
.dshw-banner-icon { flex: none; display: inline-flex; margin-top: 1px; }
.dshw-banner-text { min-width: 0; overflow-wrap: anywhere; }
.dshw-banner--error { color: var(--dshw-danger); background: color-mix(in srgb, var(--dshw-danger) 9%, transparent); border-color: color-mix(in srgb, var(--dshw-danger) 20%, transparent); }
.dshw-banner--success { color: var(--dshw-success); background: color-mix(in srgb, var(--dshw-success) 9%, transparent); border-color: color-mix(in srgb, var(--dshw-success) 20%, transparent); }
.dshw-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 38px; padding: 8px 15px; border: 1px solid transparent; border-radius: 11px; font-size: 13px; line-height: 1.3; font-weight: 600; white-space: nowrap; cursor: pointer; transition: transform 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease, box-shadow 0.15s ease; user-select: none; }
.dshw-btn:hover:not(:disabled) { transform: translateY(-1px); }
.dshw-btn:active:not(:disabled) { transform: translateY(0); }
.dshw-btn:disabled { opacity: 0.52; cursor: not-allowed; }
.dshw-btn--primary { color: #fff !important; border-color: rgba(255, 255, 255, 0.15); background: linear-gradient(135deg, #5b84ff 0%, #4a6df4 52%, #5c54e8 100%); box-shadow: 0 8px 20px rgba(74, 109, 244, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.25); }
.dshw-btn--primary:hover:not(:disabled) { box-shadow: 0 11px 25px rgba(74, 109, 244, 0.38), inset 0 1px 0 rgba(255, 255, 255, 0.28); }
.dshw-btn--primary:disabled { box-shadow: none; }
.dshw-btn--secondary { color: var(--dshw-text); border-color: var(--dshw-border); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2, #ffffff) 72%, transparent); }
.dshw-btn--secondary:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dshw-accent) 40%, var(--dshw-border)); background: color-mix(in srgb, var(--dshw-accent) 8%, var(--dsw-alias-bg-layer-2, #ffffff)); }
.dshw-btn--small { min-height: 32px; padding: 6px 11px; font-size: 12px; border-radius: 9px; }
.dshw-btn--glass { min-height: 36px; padding: 7px 13px; color: #fff !important; border-color: rgba(255, 255, 255, 0.24); background: rgba(16, 22, 36, 0.62); }
.dshw-btn--glass:hover:not(:disabled) { background: rgba(16, 22, 36, 0.68); }
.dshw-btn--text-danger { min-height: 32px; padding: 6px 9px; color: var(--dshw-danger) !important; background: transparent; font-size: 12px; font-weight: 500; }
.dshw-btn--text-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dshw-danger) 8%, transparent); }

/* ── Form controls ──────────────────────────────────────────────────────── */
.dshw-grid { display: grid; grid-template-columns: minmax(0, 1.42fr) minmax(300px, 0.88fr); gap: 20px; align-items: start; }
.dshw-col { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.dshw-card--ai { padding: 24px 25px 23px; }
.dshw-col--side > .dshw-card { padding: 21px 21px 20px; }
.dshw-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 19px; }
.dshw-card-title-wrap { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.dshw-card-icon { flex: none; display: flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 12px; }
.dshw-card-icon--violet { color: #7357ec; background: color-mix(in srgb, #7c5cff 13%, transparent); }
.dshw-card-icon--blue { color: #3977e8; background: color-mix(in srgb, #3986ff 13%, transparent); }
.dshw-card-icon--teal { color: #0d9d91; background: color-mix(in srgb, #10b4a4 13%, transparent); }
.dshw-card-title { margin: 0; font-size: 17px; line-height: 1.35; font-weight: 650; letter-spacing: -0.015em; color: var(--dshw-text); }
.dshw-card-sub { margin: 4px 0 0; color: var(--dshw-text-2); font-size: 12.5px; line-height: 1.6; }
.dshw-pill { flex: none; display: inline-flex; align-items: center; padding: 5px 9px; border-radius: 999px; font-size: 11px; line-height: 1.25; font-weight: 500; white-space: nowrap; }
.dshw-pill--privacy { color: var(--dshw-success); background: color-mix(in srgb, var(--dshw-success) 9%, transparent); border: 1px solid color-mix(in srgb, var(--dshw-success) 17%, transparent); }
.dshw-form { display: flex; flex-direction: column; gap: 17px; }
.dshw-field { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dshw-field-row { display: flex; gap: 11px; align-items: flex-start; }
.dshw-field--grow { flex: 1 1 55%; min-width: 0; }
.dshw-field--model { flex: 1 1 38%; min-width: 0; }
.dshw-field-label-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.dshw-field-label { display: flex; align-items: center; gap: 8px; font-size: 12.5px; line-height: 1.5; font-weight: 600; color: var(--dshw-text); }
.dshw-count { color: var(--dshw-text-3); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.dshw-count.is-over { color: var(--dshw-danger); }
.dshw-input, .dshw-textarea { width: 100%; border: 1px solid var(--dshw-border); border-radius: 11px; background: var(--dshw-field); color: var(--dshw-text); outline: none; transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease; }
.dshw-input { height: 38px; padding: 8px 11px; font-size: 13px; }
.dshw-textarea { display: block; min-height: 112px; padding: 11px 12px; font-size: 13px; line-height: 1.7; resize: vertical; }
.dshw-input::placeholder, .dshw-textarea::placeholder { color: var(--dshw-text-3); opacity: 0.88; }
.dshw-input:hover:not(:disabled), .dshw-textarea:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dshw-text-3) 52%, var(--dshw-border)); }
.dshw-input:focus, .dshw-textarea:focus { border-color: var(--dshw-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dshw-accent) 16%, transparent); background-color: var(--dshw-surface-solid); }
.dshw-input:disabled, .dshw-textarea:disabled { opacity: 0.62; cursor: not-allowed; }
.dshw-hint { margin: 0; color: var(--dshw-text-2); font-size: 11.5px; line-height: 1.65; }
.dshw-segmented { display: inline-flex; align-self: flex-start; flex-wrap: wrap; gap: 3px; padding: 3px; border: 1px solid color-mix(in srgb, var(--dshw-border) 76%, transparent); border-radius: 11px; background: color-mix(in srgb, var(--dshw-text) 4%, transparent); max-width: 100%; }
.dshw-segment { appearance: none; border: 0; border-radius: 8px; padding: 6px 13px; color: var(--dshw-text-2); background: transparent; font-size: 12.5px; line-height: 1.45; font-weight: 500; white-space: nowrap; cursor: pointer; transition: color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease; }
.dshw-segment:hover:not(:disabled):not(.is-active) { color: var(--dshw-text); background: color-mix(in srgb, var(--dshw-text) 5%, transparent); }
.dshw-segment.is-active { color: var(--dshw-text); background: var(--dshw-surface-solid); font-weight: 600; box-shadow: 0 1px 4px rgba(18, 32, 68, 0.12), 0 0 0 1px color-mix(in srgb, var(--dshw-border) 52%, transparent); }
.dshw-segment:disabled { opacity: 0.58; cursor: not-allowed; }
.dshw-custom-panel { display: flex; flex-direction: column; gap: 13px; padding: 14px; border: 1px solid color-mix(in srgb, var(--dshw-border) 72%, transparent); border-radius: 14px; background: color-mix(in srgb, var(--dshw-accent) 4.5%, transparent); }
.dshw-key-state { display: inline-flex; align-items: center; gap: 6px; color: var(--dshw-success); font-size: 11px; font-weight: 500; }
.dshw-key-state .dshw-live-dot { width: 6px; height: 6px; box-shadow: none; }
.dshw-custom-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.dshw-custom-buttons { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.dshw-check { display: inline-flex; align-items: center; gap: 7px; color: var(--dshw-text-2); font-size: 12px; cursor: pointer; user-select: none; }
.dshw-check input { width: 15px; height: 15px; margin: 0; accent-color: var(--dshw-accent); cursor: pointer; }
.dshw-examples { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 1px; }
.dshw-examples-label { color: var(--dshw-text-3); font-size: 11.5px; margin-right: 2px; }
.dshw-example { border: 1px solid var(--dshw-border); border-radius: 7px; padding: 3px 8px; color: var(--dshw-text-2); background: color-mix(in srgb, var(--dshw-text) 3%, transparent); font-size: 11.5px; line-height: 1.5; cursor: pointer; transition: color 0.15s ease, border-color 0.15s ease, background-color 0.15s ease; }
.dshw-example:hover:not(:disabled) { color: var(--dshw-accent-strong); border-color: color-mix(in srgb, var(--dshw-accent) 42%, var(--dshw-border)); background: var(--dshw-accent-soft); }
.dshw-example:disabled { opacity: 0.56; cursor: not-allowed; }
.dshw-generate-row { display: flex; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; gap: 14px; padding-top: 2px; }
.dshw-aspect-wrap { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.dshw-generate { min-width: 152px; min-height: 42px; padding: 10px 18px; border-radius: 12px; font-size: 13.5px; }
.dshw-card-message { margin-top: 13px; }
.dshw-generating-note { display: flex; align-items: center; gap: 8px; margin: 12px 0 0; color: var(--dshw-accent-strong); font-size: 12px; line-height: 1.65; }
.dshw-generating-note::before { content: ""; width: 5px; height: 5px; flex: none; border-radius: 50%; background: currentColor; animation: dshw-pulse 1.2s ease-in-out infinite; }
.dshw-spinner { display: inline-block; flex: none; border: 2px solid color-mix(in srgb, currentColor 24%, transparent); border-top-color: currentColor; border-radius: 50%; animation: dshw-spin 0.8s linear infinite; }
@keyframes dshw-spin { to { transform: rotate(360deg); } }
@keyframes dshw-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
@keyframes dshw-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }

/* ── Upload ─────────────────────────────────────────────────────────────── */
.dshw-visually-hidden { position: absolute !important; width: 1px !important; height: 1px !important; padding: 0 !important; margin: -1px !important; overflow: hidden !important; clip: rect(0, 0, 0, 0) !important; white-space: nowrap !important; border: 0 !important; }
.dshw-drop { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 25px 16px 22px; min-height: 192px; border: 1.5px dashed color-mix(in srgb, var(--dshw-text-3) 46%, transparent); border-radius: 15px; background: color-mix(in srgb, var(--dshw-accent) 4%, transparent); text-align: center; cursor: pointer; transition: background-color 0.18s ease, border-color 0.18s ease, transform 0.18s ease; }
.dshw-drop:hover:not(.is-busy), .dshw-drop.is-dragging { border-color: var(--dshw-accent); background: var(--dshw-accent-soft); }
.dshw-drop.is-dragging { transform: scale(1.012); }
.dshw-drop.is-busy { cursor: progress; opacity: 0.75; }
.dshw-drop-icon { display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; margin-bottom: 12px; border-radius: 16px; color: var(--dshw-accent-strong); background: color-mix(in srgb, var(--dshw-accent) 13%, transparent); animation: dshw-float 4s ease-in-out infinite; }
.dshw-drop-title { font-size: 13px; font-weight: 600; color: var(--dshw-text); line-height: 1.55; }
.dshw-drop-sub { margin-top: 3px; color: var(--dshw-text-3); font-size: 11.5px; }
.dshw-drop-formats { display: flex; gap: 5px; margin-top: 13px; }
.dshw-drop-formats span { padding: 2px 7px; border: 1px solid var(--dshw-border); border-radius: 5px; color: var(--dshw-text-3); font-size: 10px; line-height: 1.5; font-weight: 600; letter-spacing: 0.04em; }

/* ── Display controls ───────────────────────────────────────────────────── */
.dshw-brightness-value { display: inline-flex; align-items: center; justify-content: center; min-width: 43px; padding: 1px 7px; border: 1px solid var(--dshw-border); border-radius: 6px; background: color-mix(in srgb, var(--dshw-text) 4%, transparent); color: var(--dshw-text); font-size: 11.5px; line-height: 1.6; font-weight: 600; font-variant-numeric: tabular-nums; }
.dshw-range { appearance: none; -webkit-appearance: none; width: 100%; height: 22px; margin: 0; padding: 0; background: transparent; cursor: pointer; accent-color: var(--dshw-accent); }
.dshw-range::-webkit-slider-runnable-track { height: 5px; border-radius: 999px; background: linear-gradient(90deg, color-mix(in srgb, var(--dshw-accent) 65%, transparent), color-mix(in srgb, var(--dshw-text-3) 28%, transparent)); }
.dshw-range::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -5.5px; border: 2px solid var(--dshw-surface-solid); border-radius: 50%; background: var(--dshw-accent); box-shadow: 0 1px 5px rgba(18, 32, 68, 0.3); }
.dshw-range::-moz-range-track { height: 5px; border-radius: 999px; background: color-mix(in srgb, var(--dshw-text-3) 30%, transparent); }
.dshw-range::-moz-range-thumb { width: 14px; height: 14px; border: 2px solid var(--dshw-surface-solid); border-radius: 50%; background: var(--dshw-accent); box-shadow: 0 1px 5px rgba(18, 32, 68, 0.3); }
.dshw-range:disabled { opacity: 0.56; cursor: not-allowed; }
.dshw-range-scale { display: flex; justify-content: space-between; margin-top: -3px; color: var(--dshw-text-3); font-size: 10.5px; line-height: 1.4; }
.dshw-apply { align-self: flex-start; margin-top: 1px; }

/* ── States and footer ──────────────────────────────────────────────────── */
.dshw-state-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; min-height: 300px; padding: 36px 24px; text-align: center; color: var(--dshw-text-2); font-size: 13px; }
.dshw-state-card > strong { color: var(--dshw-text); font-size: 16px; font-weight: 600; }
.dshw-state-icon { display: flex; align-items: center; justify-content: center; width: 58px; height: 58px; margin-bottom: 4px; border-radius: 18px; color: var(--dshw-danger); background: color-mix(in srgb, var(--dshw-danger) 10%, transparent); }
.dshw-state-card .dshw-btn { margin-top: 12px; }
.dshw-state-card--error .dshw-btn { background: var(--dshw-accent); box-shadow: none; }
.dshw-footer { display: flex; align-items: center; justify-content: center; gap: 7px; padding: 21px 8px 0; color: var(--dshw-text-3); font-size: 11.5px; line-height: 1.6; text-align: center; }

/* ── Responsive and motion preferences ──────────────────────────────────── */
@media (max-width: 980px) {
  .dshw-shell { padding: 24px 22px 30px; }
  .dshw-grid { grid-template-columns: minmax(0, 1fr); }
  .dshw-col--side { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; }
}
@media (max-width: 760px) {
  .dshw-shell { padding: 20px 16px 26px; }
  .dshw-header { flex-direction: column; align-items: flex-start; gap: 14px; }
  .dshw-status { min-width: 0; }
  .dshw-status div > span { max-width: 290px; }
  .dshw-preview { height: 230px; }
  .dshw-placeholder-content { padding: 18px; gap: 12px; max-width: 90%; }
  .dshw-placeholder-icon { width: 52px; height: 52px; border-radius: 15px; }
  .dshw-placeholder-title { font-size: 17px; }
  .dshw-placeholder-sub { font-size: 12px; }
  .dshw-preview-bottom { align-items: flex-end; padding: 40px 13px 13px; }
  .dshw-preview-caption strong { font-size: 13px; }
  .dshw-preview-caption span { font-size: 11px; }
  .dshw-card--ai, .dshw-col--side > .dshw-card { padding: 18px 16px; }
  .dshw-card-head { flex-wrap: wrap; }
  .dshw-col--side { display: flex; }
  .dshw-field-row { flex-direction: column; gap: 13px; }
  .dshw-field--grow, .dshw-field--model { flex: none; width: 100%; }
  .dshw-generate { width: 100%; }
  .dshw-generate-row { align-items: stretch; }
  .dshw-pill--privacy { margin-left: 50px; }
}
@media (max-width: 440px) {
  .dshw-preview-chip--soft { display: none; }
  .dshw-preview-bottom { flex-direction: column; align-items: stretch; gap: 10px; }
  .dshw-btn--glass { align-self: flex-start; }
  .dshw-placeholder-content { flex-direction: column; text-align: center; }
  .dshw-segment { padding: 6px 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .dshw-page *, .dshw-page *::before, .dshw-page *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
}
`;

    return {
      inject,
      apply,
      // Exported for diagnostics and boundary tests; the slot runtime uses inject/apply only.
      __test: {
        PANEL_ID, API_BASE, STYLE_ID, MIN_BRIGHTNESS, MAX_BRIGHTNESS, MAX_DIM,
        brightnessFromDim, dimFromBrightness, surfaceStrength, CSS, shared,
        WallpaperPage, Preview, AiStudio, UploadCard, DisplayCard,
      },
    };
  },
});
