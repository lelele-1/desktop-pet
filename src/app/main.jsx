import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import './styles.css';

const isTauri = typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);

function App() {
  const [health, setHealth] = useState(null);
  const [debugVisible, setDebugVisible] = useState(false);
  const [petState, setPetState] = useState('idle');
  const [bubble, setBubble] = useState('');
  const dragRef = useRef(null);

  const refreshHealth = useCallback(async () => {
    setPetState('thinking');
    try {
      const result = isTauri
        ? await invoke('sidecar_health')
        : await fetch('http://127.0.0.1:43117/health').then((res) => res.json());
      setHealth(result);
      setPetState(result?.ok ? 'idle' : 'error');
    } catch (error) {
      setHealth({ ok: false, error: error?.message ?? String(error) });
      setPetState('error');
    }
  }, []);

  useEffect(() => {
    refreshHealth();
  }, [refreshHealth]);

  const clampWindow = useCallback(() => {
    if (!isTauri) return;
    invoke('clamp_pet_window').catch(() => {});
  }, []);

  const beginPetPointer = useCallback((event) => {
    if (!isTauri || event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      downClientX: event.clientX,
      downClientY: event.clientY,
      draggingStarted: false
    };
  }, []);

  const movePetPointer = useCallback(async (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const distance = Math.hypot(event.clientX - drag.downClientX, event.clientY - drag.downClientY);
    if (drag.draggingStarted || distance < 8) return;

    drag.draggingStarted = true;
    try {
      await getCurrentWindow().startDragging();
      window.setTimeout(clampWindow, 80);
    } catch {
      setBubble('拖动暂时不可用');
      window.setTimeout(() => setBubble(''), 1600);
    }
  }, [clampWindow]);

  const endPetPointer = useCallback((event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (drag.draggingStarted) {
      event.preventDefault();
      clampWindow();
    }
  }, [clampWindow]);

  const checkByDoubleClick = useCallback(async (event) => {
    event.preventDefault();
    event.stopPropagation();
    setBubble('正在检查后台状态…');
    await refreshHealth();
    setBubble('后台状态已更新');
    window.setTimeout(() => setBubble(''), 1800);
  }, [refreshHealth]);

  return (
    <main className="desktop-pet-stage" onPointerUp={clampWindow} onPointerCancel={clampWindow}>
      {bubble && <div className="pet-bubble">{bubble}</div>}

      {debugVisible && (
        <section className="debug-bubble" role="status">
          <strong>调试状态</strong>
          <span>{health?.ok ? 'sidecar / SQLite / agent 已就绪' : '后台未连接'}</span>
          {health?.error && <small>{health.error}</small>}
        </section>
      )}

      <div
        className={`pet pet--${petState}`}
        role="button"
        tabIndex={0}
        aria-label="桌宠"
        title="右键查看调试状态，拖动我可以移动位置"
        onPointerDown={beginPetPointer}
        onPointerMove={movePetPointer}
        onPointerUp={endPetPointer}
        onPointerCancel={endPetPointer}
        onClick={(event) => {
          if (event.detail === 1) {
            event.preventDefault();
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          setDebugVisible((visible) => !visible);
          if (!debugVisible) refreshHealth();
        }}
        onDoubleClick={checkByDoubleClick}
      >
        <span className="pet__ear pet__ear--left" />
        <span className="pet__ear pet__ear--right" />
        <span className="pet__face">
          <span className="pet__eye pet__eye--left" />
          <span className="pet__eye pet__eye--right" />
          <span className="pet__mouth" />
        </span>
        <span className="pet__body">
          <span className="pet__paw pet__paw--left" />
          <span className="pet__paw pet__paw--right" />
        </span>
        <span className="pet__shadow" />
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
