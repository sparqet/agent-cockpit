import { FitAddon } from '@xterm/addon-fit';
import { Terminal as Screen } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef } from 'react';

/** The agent's real terminal, for everything a text box cannot do. */
export function Terminal({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const screen = new Screen({
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 4000,
      theme: { background: '#181818', foreground: '#f1f1f1', cursor: '#f1f1f1' },
    });
    const fit = new FitAddon();
    screen.loadAddon(fit);
    screen.open(box.current);
    const socket = new WebSocket(`ws://${location.host}/api/terminals/${id}`);
    const send = (message: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    const resize = () => {
      fit.fit();
      send({ type: 'resize', columns: screen.cols, rows: screen.rows });
    };
    socket.onopen = resize;
    socket.onmessage = ({ data }: MessageEvent<string>) => screen.write(data);
    screen.onData((data) => send({ type: 'input', data }));
    const observer = new ResizeObserver(resize);
    observer.observe(box.current);
    screen.focus();
    return () => {
      observer.disconnect();
      socket.close();
      screen.dispose();
    };
  }, [id]);
  return <div className="agent-terminal" ref={box} />;
}
