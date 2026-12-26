/** Voix française du navigateur. Sans voix française, `say` renvoie faux et seuls les sous-titres restent. */
export class Voice {
  private readonly speech = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  private voice: SpeechSynthesisVoice | null = null;
  /** Gardée en mémoire : sinon certains navigateurs oublient de prévenir de la fin. */
  private current: SpeechSynthesisUtterance | null = null;
  private readonly choose = () => {
    // Les voix « naturelles » sonnent bien mieux que les anciennes.
    const score = ({ name, lang }: SpeechSynthesisVoice) => (/natural|premium|enhanced|amélior/i.test(name) ? 4 : /google/i.test(name) ? 2 : 0) + (/fr.FR/i.test(lang) ? 1 : 0);
    const french = this.speech?.getVoices().filter(({ lang }) => /^fr/i.test(lang)) ?? [];
    this.voice = french.sort((a, b) => score(b) - score(a))[0] ?? null;
  };

  /** `onTalk` : vrai quand la voix commence, faux quand elle s'arrête. Pour baisser le moteur. */
  constructor(private readonly onTalk: (talking: boolean) => void) {
    this.choose();
    // La liste des voix arrive souvent un peu après la page.
    this.speech?.addEventListener('voiceschanged', this.choose);
  }

  say(text: string, urgent: boolean): boolean {
    if (!this.speech || !this.voice) return false;
    if (this.current && !urgent) return true;
    this.stop();
    const line = new SpeechSynthesisUtterance(text);
    line.voice = this.voice;
    line.lang = this.voice.lang;
    // Un commentateur parle vite, et plus haut quand il s'enflamme.
    line.rate = urgent ? 1.25 : 1.12;
    line.pitch = urgent ? 1.25 : 1.05;
    line.onstart = () => {
      if (this.current === line) this.onTalk(true);
    };
    line.onend = line.onerror = () => {
      if (this.current !== line) return;
      this.current = null;
      this.onTalk(false);
    };
    this.current = line;
    this.speech.speak(line);
    return true;
  }

  stop(): void {
    if (!this.current) return;
    this.current = null;
    this.speech?.cancel();
    this.onTalk(false);
  }

  dispose(): void {
    this.stop();
    this.speech?.removeEventListener('voiceschanged', this.choose);
  }
}
