import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/app/I18nProvider';
import { IntroAnimation } from '../src/features/intro/IntroAnimation';

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
const originalAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');

function renderIntro(onClose = vi.fn()) {
  render(
    <I18nProvider>
      <IntroAnimation onClose={onClose} />
    </I18nProvider>,
  );
  return onClose;
}

describe('LBI cinematic introduction', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (originalMatchMedia) {
      Object.defineProperty(window, 'matchMedia', originalMatchMedia);
    } else {
      Reflect.deleteProperty(window, 'matchMedia');
    }
    if (originalAudioContext) {
      Object.defineProperty(window, 'AudioContext', originalAudioContext);
    } else {
      Reflect.deleteProperty(window, 'AudioContext');
    }
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('can be skipped immediately and remembers the choice for this session', async () => {
    const user = userEvent.setup();
    const onClose = renderIntro();

    expect(
      await screen.findByRole('heading', { name: 'Local businesses have potential.' }),
    ).toBeVisible();
    await user.click(screen.getAllByRole('button', { name: 'Skip Intro' })[0]);

    expect(onClose).toHaveBeenCalledOnce();
    expect(window.sessionStorage.getItem('lbi_intro_seen')).toBe('true');
  });

  it('pauses, resumes, and switches intro language without a page reload', async () => {
    const user = userEvent.setup();
    renderIntro();

    await user.click(screen.getByRole('button', { name: 'Pause Animation' }));
    expect(screen.getByRole('button', { name: 'Resume Animation' })).toBeVisible();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Introduction language' }), 'te');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'స్థానిక వ్యాపారాలకు అపారమైన సామర్థ్యం ఉంది.' })).toBeVisible();
      expect(screen.getByText('ప్రారంభంలో శబ్దం నిలిపివేయబడింది.')).toBeVisible();
      expect(window.localStorage.getItem('lbi_language')).toBe('te');
    });

    await user.selectOptions(screen.getByRole('combobox', { name: 'పరిచయ భాష' }), 'hi');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'स्थानीय व्यवसायों में क्षमता है।' })).toBeVisible();
      expect(screen.getByText('ध्वनि डिफ़ॉल्ट रूप से बंद है।')).toBeVisible();
      expect(window.localStorage.getItem('lbi_language')).toBe('hi');
    });

    await user.click(screen.getByRole('button', { name: 'एनिमेशन फिर शुरू करें' }));
    expect(screen.getByRole('button', { name: 'एनिमेशन रोकें' })).toBeVisible();
  });

  it('starts muted and plays a soft scene chime only after the sound toggle is enabled', async () => {
    const oscillator = {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      addEventListener: vi.fn(),
    };
    const gain = {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
    const audioContext = {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createOscillator: vi.fn(() => oscillator),
      createGain: vi.fn(() => gain),
    };
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      value: vi.fn(() => audioContext),
    });

    const user = userEvent.setup();
    renderIntro();

    expect(screen.getByRole('button', { name: 'Sound Off' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(audioContext.createOscillator).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Sound Off' }));
    expect(await screen.findByRole('button', { name: 'Sound On' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(audioContext.createOscillator).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Sound On' }));
    expect(screen.getByRole('button', { name: 'Sound Off' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('announces when sound is unavailable instead of silently enabling it', async () => {
    Reflect.deleteProperty(window, 'AudioContext');
    const user = userEvent.setup();
    renderIntro();

    await user.click(screen.getByRole('button', { name: 'Sound Off' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Sound is unavailable in this browser.',
    );
    expect(screen.getByRole('button', { name: 'Sound Off' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('offers a static introduction and continue action when reduced motion is preferred', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    const onClose = renderIntro();

    expect(
      await screen.findByRole('heading', { name: 'LBI — Local Business Investor' }),
    ).toBeVisible();
    expect(screen.getByRole('list').querySelectorAll('li')).toHaveLength(7);
    await userEvent.click(screen.getByRole('button', { name: 'Continue to Website' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(window.sessionStorage.getItem('lbi_intro_seen')).toBe('true');
  });

  it('plays the seven-scene timeline for 50 seconds, then transitions to the website', async () => {
    vi.useFakeTimers();
    const pendingFrames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      pendingFrames.push(callback);
      return pendingFrames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const onClose = renderIntro();

    await act(() => {
      for (let second = 1; second <= 50; second += 1) {
        const nextFrame = pendingFrames.shift();
        expect(nextFrame).toBeDefined();
        nextFrame?.(second * 1_000);
      }
    });
    expect(screen.getByRole('heading', { name: 'Local Business Investor' })).toBeVisible();
    expect(window.sessionStorage.getItem('lbi_intro_seen')).toBe('true');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('supports Escape as a keyboard skip shortcut', async () => {
    const onClose = renderIntro();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
