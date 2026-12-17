import { describe, expect, it } from 'vitest';
import { createSubmissions } from '../src/submission';

/** A GPU that only notes what reaches it, in order. */
function fake() {
  const log: string[] = [];
  let staged = new Uint8Array();
  const queue = {
    submit: (list: { does: string[] }[]) => { log.push('submit'); for (const c of list) log.push(...c.does.map((d) => d.replace(/@(\d+)/, (_, at) => String(staged[Number(at)])))); },
    writeBuffer: (b: { label?: string }, _o: number, data: Uint8Array) => { if (b.label === 'writes') staged = data.slice(); else log.push(`write ${b.label} ${data[0]}`); },
    writeTexture: () => log.push('texture'),
    onSubmittedWorkDone: () => Promise.resolve(),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const device: any = {
    queue,
    createBuffer: (d: object) => ({ ...d, destroy: () => log.push('destroy') }),
    createTexture: (d: object) => ({ ...d, destroy: () => log.push('destroy') }),
    createCommandEncoder: () => { const does: string[] = []; return { beginRenderPass: () => ({}), copyBufferToBuffer: (_s: object, at: number, b: { label: string }) => does.push(`copy ${b.label} @${at}`), finish: () => ({ does }) }; },
  };
  return { log, device: device, pass: (name: string) => ({ does: [name] }) };
}
const four = (v: number) => new Uint8Array([v, 0, 0, 0]);

describe('a frame in one submission', () => {
  it('keeps the order of what is painted and what is written in between', () => {
    const { log, device, pass } = fake(), frame = createSubmissions(device), numbers = device.createBuffer({ label: 'n', size: 4, usage: 8 });
    frame.begin();
    device.queue.writeBuffer(numbers, 0, four(1));
    device.queue.submit([pass('A')]);
    device.queue.writeBuffer(numbers, 0, four(2));
    device.queue.submit([pass('B')]);
    device.queue.writeBuffer(numbers, 0, four(3));
    device.queue.submit([pass('C')]);
    expect(log).toEqual(['write n 1']);
    frame.end();
    expect(log).toEqual(['write n 1', 'submit', 'A', 'copy n 2', 'B', 'copy n 3', 'C']);
  });
  it('hands over what waits before letting go of a buffer or writing a picture', () => {
    const { log, device, pass } = fake(), frame = createSubmissions(device), old = device.createBuffer({ size: 4, usage: 8 });
    frame.begin();
    device.queue.submit([pass('A')]);
    old.destroy();
    device.queue.submit([pass('B')]);
    device.queue.writeTexture({} as never, new Uint8Array(4), {}, [1, 1]);
    frame.end();
    expect(log).toEqual(['submit', 'A', 'destroy', 'submit', 'B', 'texture']);
  });
  it('splits a very long frame, and submits at once outside a frame', () => {
    const { log, device, pass } = fake(), frame = createSubmissions(device);
    device.queue.submit([pass('A')]);
    expect(log).toEqual(['submit', 'A']);
    frame.begin();
    for (let i = 0; i < 100; i++) device.queue.submit([pass('x')]);
    frame.end();
    expect(log.filter((l) => l === 'submit')).toHaveLength(4);
  });
});
