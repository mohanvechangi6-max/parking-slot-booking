import { Link } from 'react-router-dom';

const features = [
  {
    number: '01',
    title: 'Live availability',
    text: 'See real-time slot status, hourly pricing, and location information before you leave home.',
  },
  {
    number: '02',
    title: 'Quick booking flow',
    text: 'Choose your preferred time in seconds and reserve without the usual parking stress.',
  },
  {
    number: '03',
    title: 'Smart operations',
    text: 'Keep inventory, occupancy, and pricing aligned with a clean admin dashboard built for speed.',
  },
];

const metrics = [
  { label: 'Spots monitored', value: '12k+' },
  { label: 'Avg. booking time', value: '2 min' },
  { label: 'Customer rating', value: '4.9/5' },
];

const heroLedeText = 'Reserve a spot in minutes, avoid the stress of circling, and arrive to a smoother city day.';
const heroLedeColors = ['#dfe7e4', '#f0d27d', '#a6d9cd', '#c6b8f1', '#ffd2aa'];
const heroLedeWords = heroLedeText.split(' ');

function Home() {
  let revealIndex = 0;

  return (
    <main className="home-page">
      <section className="home-hero">
        <div className="home-video-wrap">
          <video className="home-video" autoPlay muted loop playsInline>
            <source src="https://cdn.dribbble.com/userupload/24877163/file/large-8352d6fd417a1ee8b59a2dad6dfe22ee.mp4" type="video/mp4" />
          </video>
        </div>
        <div className="hero-glow hero-glow-one" />
        <div className="hero-glow hero-glow-two" />

        <div className="hero-content">
          <p className="eyebrow">
            <span className="pulse-dot" /> Premium parking experience
          </p>
          <h1 aria-label="Park faster Feel better.">
            <span className="hero-title-line" aria-hidden="true">
              <span className="hero-title-text">
                {Array.from('Park faster').map((letter, index) => (
                  <span className="hero-title-letter" style={{ animationDelay: `${index * 90}ms` }} key={index}>
                    {letter === ' ' ? '\u00a0' : letter}
                  </span>
                ))}
              </span>
            </span>
            <span className="hero-title-line" aria-hidden="true">
              <span className="hero-title-text hero-title-text-second">
                <em>
                  {Array.from('Feel better.').map((letter, index) => (
                    <span className="hero-title-letter" style={{ animationDelay: `${1100 + index * 90}ms` }} key={index}>
                      {letter === ' ' ? '\u00a0' : letter}
                    </span>
                  ))}
                </em>
              </span>
            </span>
          </h1>
          <p className="hero-lede">
            <span className="sr-only">{heroLedeText}</span>
            <span className="hero-lede-reveal" aria-hidden="true">
              {heroLedeWords.map((word, wordIndex) => (
                <span className="hero-lede-word" style={{ color: heroLedeColors[wordIndex % heroLedeColors.length] }} key={wordIndex}>
                  {Array.from(word).map((letter, letterIndex) => {
                    const animationDelay = `${1700 + revealIndex * 18}ms`;
                    revealIndex += 1;
                    return (
                      <span className="hero-lede-letter" style={{ animationDelay }} key={`${word}-${letterIndex}`}>
                        {letter}
                      </span>
                    );
                  })}
                </span>
              ))}
            </span>
          </p>

          <div className="hero-actions">
            <Link className="button button-primary" to="/slots">
              Find a parking spot <span>↗</span>
            </Link>
            <Link className="button button-quiet" to="/create-account">
              Create free account
            </Link>
          </div>

          <div className="hero-proof">
            <span>●</span> Live availability <i /> <span>⌁</span> Instant confirmation
          </div>
        </div>

      </section>

      <section className="signal-strip">
        <p>Built for the moments between leaving and arriving.</p>
        <div className="signal-stats">
          <span><strong>24/7</strong> visibility</span>
          <span><strong>3 taps</strong> to reserve</span>
          <span><strong>0</strong> parking loops</span>
        </div>
      </section>
    </main>
  );
}

export default Home;
