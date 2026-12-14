import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { parkingService } from '../services/parkbayService';
import { formatMoney } from '../utils/format';

const features = [
  {
    number: '01',
    title: 'Know before you go',
    text: 'See live available, reserved, and occupied spaces before heading to a parking location.',
  },
  {
    number: '02',
    title: 'A smoother booking',
    text: 'Choose a location, parking period, and vehicle details in one straightforward flow.',
  },
  {
    number: '03',
    title: 'Your booking, all in one place',
    text: 'Keep your booking details, entry ticket, and reservation status together in My bookings.',
  },
];

const heroLedeText = 'Reserve a spot in minutes, avoid the stress of circling, and arrive to a smoother city day.';
const heroLedeColors = ['#dfe7e4', '#f0d27d', '#a6d9cd', '#c6b8f1', '#ffd2aa'];
const heroLedeWords = heroLedeText.split(' ');

function Home() {
  const navigate = useNavigate();
  const [location, setLocation] = useState('');
  const [popularLocations, setPopularLocations] = useState([]);
  const [locationError, setLocationError] = useState('');
  let revealIndex = 0;

  useEffect(() => {
    let active = true;
    parkingService.search({ sort: 'rating', limit: 8 })
      .then((data) => {
        if (active) setPopularLocations(data.parkings);
      })
      .catch(() => {
        if (active) setLocationError('Parking locations are temporarily unavailable.');
      });

    return () => { active = false; };
  }, []);

  const handleLocationSearch = (event) => {
    event.preventDefault();
    const searchLocation = location.trim();
    navigate(searchLocation ? `/parkings?q=${encodeURIComponent(searchLocation)}` : '/parkings');
  };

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

          <form className="home-location-search" onSubmit={handleLocationSearch}>
            <label htmlFor="home-location">Where do you want to park?</label>
            <div className="home-location-search-row">
              <span className="home-search-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none"><path d="M20 10.2c0 5.2-8 11.3-8 11.3S4 15.4 4 10.2a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
              </span>
              <input
                id="home-location"
                type="search"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Search a mall, street, or area"
                list="home-popular-locations"
                autoComplete="off"
              />
              <datalist id="home-popular-locations">
                {popularLocations.map((item) => <option value={item.address.city} key={item._id} />)}
              </datalist>
              <button type="submit">Find Parking <span aria-hidden="true">↗</span></button>
            </div>
          </form>

          <div className="hero-actions home-secondary-actions">
            <Link className="button button-quiet" to="/register">Create free account</Link>
            <Link className="home-browse-link" to="/parkings">Browse all parking spots <span aria-hidden="true">→</span></Link>
          </div>

          <div className="hero-proof">
            <span>●</span> Live availability <i /> <span>⌁</span> Instant confirmation
          </div>
        </div>

        <aside className="home-hero-map-preview" aria-label="Live parking map preview">
          <div className="home-hero-map-surface">
            <svg viewBox="0 0 480 260" role="img" aria-label="Stylized live parking map">
              <path className="home-map-park" d="M18 20 176 8l34 43-22 58-149 14L6 67Zm284 146 144-18 17 91-156 25-36-44Z" />
              <path className="home-map-road" d="m-20 174 525-76M72-18l114 303M280-20 177 282M360-20 463 286M-8 71l488 128" />
              <path className="home-map-road-line" d="m-20 174 525-76M72-18l114 303M280-20 177 282M360-20 463 286M-8 71l488 128" />
              <path className="home-map-lane" d="m17 32 121-10 18 27-16 30-117 12Zm200 36 96-12-13 39-82 14Zm-25 122 95-14 17 27-93 17Z" />
            </svg>
            {[
              ['home-map-pin-one', 'P'],
              ['home-map-pin-two', 'P'],
              ['home-map-pin-three', 'P'],
              ['home-map-pin-four', 'P'],
            ].map(([className, label]) => (
              <span className={`home-map-pin ${className}`} key={className}><b>{label}</b></span>
            ))}
            <span className="home-map-preview-label">LIVE MAP</span>
          </div>
          <div className="home-map-status-card">
            <span className="home-map-status-title"><i /> LIVE PARKING</span>
            <strong>{popularLocations.reduce((sum, parking) => sum + (parking.availability?.availableNow || 0), 0)} <small>open now</small></strong>
            {popularLocations.length > 0 && (
              <span>Starting at {formatMoney(Math.min(...popularLocations.map((parking) => Number(parking.hourlyPrice || 0))))}/hr</span>
            )}
          </div>
        </aside>

      </section>

      <section className="signal-strip">
        <p>Built for the moments between leaving and arriving.</p>
        <div className="signal-stats">
          <span><strong>24/7</strong> visibility</span>
          <span><strong>3 taps</strong> to reserve</span>
          <span><strong>0</strong> parking loops</span>
        </div>
      </section>

      <section className="popular-section" aria-labelledby="popular-heading">
        <div className="popular-section-heading">
          <div>
            <span>YOUR CITY, WITH ROOM TO PARK</span>
            <h2 id="popular-heading">Popular parking locations</h2>
          </div>
          <Link to="/parkings">Explore all spots <span aria-hidden="true">↗</span></Link>
        </div>
        {locationError && <p className="popular-location-message" role="status">{locationError}</p>}
        {!locationError && popularLocations.length === 0 ? (
          <p className="popular-location-message">Parking locations will appear here as they are added to ParkBay.</p>
        ) : (
          <div className="popular-location-grid">
            {popularLocations.map((item, index) => (
              <Link
                className={`popular-location-card popular-location-card-${index + 1}`}
                to={`/parkings/${item._id}`}
                key={item._id}
              >
                <span className="popular-location-number">0{index + 1}</span>
                <span className="popular-location-pin" aria-hidden="true">P</span>
                <span className="popular-location-copy">
                  <strong>{item.name}</strong>
                  <small>{item.address.city} · {item.availability.availableNow} of {item.availability.activeSlots} free now · {formatMoney(item.hourlyPrice)}/hr</small>
                </span>
                <span className="popular-location-arrow" aria-hidden="true">↗</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="feature-section" aria-labelledby="benefits-heading">
        <div className="section-heading">
          <p className="home-section-kicker">PARKBAY, MADE FOR YOUR ROUTINE</p>
          <h2 id="benefits-heading">Less searching.<br /><em>More arriving.</em></h2>
          <p className="home-benefits-intro">Useful parking information and a simple booking flow, from search to arrival.</p>
        </div>
        <div className="feature-list">
          {features.map((feature) => (
            <article className="feature-row" key={feature.number}>
              <span className="feature-number">{feature.number}</span>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
              <span className="feature-arrow" aria-hidden="true">↗</span>
            </article>
          ))}
        </div>
      </section>

      <section className="home-cta">
        <div>
          <p className="home-section-kicker">MAKE YOUR NEXT ARRIVAL EASIER</p>
          <h2>Your spot is<br /><em>one search away.</em></h2>
        </div>
        <Link className="button button-primary" to="/parkings">Find Parking <span>↗</span></Link>
      </section>
    </main>
  );
}

export default Home;
