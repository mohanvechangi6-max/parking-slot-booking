import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { parkingService } from '../services/parkbayService';
import { formatMoney } from '../utils/format';
import { parkingTypeLabel } from '../utils/parkingTypes';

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
const popularLocationFallbackPhotos = [
  'https://images.unsplash.com/photo-1506521781263-d8422e82f27a?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1590674899484-d5640e854abe?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1503736334956-4c8f8e92946d?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1558980664-10e7170b5df9?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1544636331-e26879cd4d9b?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1489824904134-891ab64532f1?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1494976388531-d1058494cdd8?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1504215680853-026ed2a45def?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1542362567-b07e54358753?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1493238792000-8113da705763?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1511919884226-fd3cad34687c?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1502877338535-766e1452684a?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1553440569-bcc63803a83d?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1525609004556-c46c7d6cf023?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=900&q=85',
  'https://images.unsplash.com/photo-1517524008697-84bbe3c3fd98?auto=format&fit=crop&w=900&q=85',
];

function Home() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [location, setLocation] = useState('');
  const [popularLocations, setPopularLocations] = useState([]);
  const [locationError, setLocationError] = useState('');
  let revealIndex = 0;

  useEffect(() => {
    let active = true;
    const loadAllLocations = async () => {
      const firstPage = await parkingService.search({ sort: 'rating', limit: 100, page: 1 });
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(0, firstPage.pages - 1) }, (_, index) =>
          parkingService.search({ sort: 'rating', limit: 100, page: index + 2 })),
      );
      return [...firstPage.parkings, ...remainingPages.flatMap((page) => page.parkings)];
    };

    loadAllLocations()
      .then((locations) => {
        if (active) setPopularLocations(locations);
      })
      .catch(() => {
        if (active) setLocationError('Parking locations are temporarily unavailable.');
      });

    return () => { active = false; };
  }, []);

  useEffect(() => {
    const elements = document.querySelectorAll('.popular-location-card.scroll-reveal, .feature-row.scroll-reveal');
    if (!('IntersectionObserver' in window) || elements.length === 0) {
      elements.forEach((element) => element.classList.add('is-visible'));
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.16, rootMargin: '0px 0px -8% 0px' });

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [popularLocations]);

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
        <video className="popular-section-video" autoPlay muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1}>
          <source src="https://cdn.dribbble.com/userupload/14066889/file/original-126962a2d4c696887c1abb28b417ce2a.mp4" type="video/mp4" />
        </video>
        <div className="popular-section-shade" aria-hidden="true" />
        <div className="popular-section-content">
        <div className="popular-section-heading">
          <div>
            <span>YOUR CITY, WITH ROOM TO PARK</span>
            <h2 id="popular-heading" className="popular-section-title" aria-label="Popular parking locations">
              <span aria-hidden="true">{Array.from('Popular parking locations').map((letter, index) => (
                <span className="popular-title-letter" style={{ animationDelay: `${index * 32}ms` }} key={`${letter}-${index}`}>
                  {letter === ' ' ? '\u00a0' : letter}
                </span>
              ))}</span>
            </h2>
          </div>
          <Link to="/parkings">Explore all spots <span aria-hidden="true">↗</span></Link>
        </div>
        {locationError && <p className="popular-location-message" role="status">{locationError}</p>}
        {!locationError && popularLocations.length === 0 ? (
          <p className="popular-location-message">Parking locations will appear here as they are added to ParkBay.</p>
        ) : (
          <div className="popular-location-grid">
            {popularLocations.map((item, index) => (
              <div className="popular-location-item" key={item._id}>
              <Link
                className={`popular-location-card popular-location-card-${index + 1} scroll-reveal`}
                to={`/parkings/${item._id}`}
                style={{ '--reveal-index': Math.min(index, 11) }}
              >
                {item.photos?.[0]?.url ? (
                  <img
                    className="popular-location-photo"
                    src={item.photos[0].url}
                    alt={`${item.name} parking`}
                    loading="lazy"
                  />
                ) : (
                  <img
                    className="popular-location-photo"
                    src={popularLocationFallbackPhotos[index % popularLocationFallbackPhotos.length]}
                    alt={`${item.name} parking`}
                    loading="lazy"
                  />
                )}
                <span className="popular-location-number">{String(index + 1).padStart(2, '0')}</span>
                <span className="popular-location-pin" aria-hidden="true">P</span>
                <span className="popular-location-copy">
                  <strong>{item.name}</strong>
                  <small>{item.address.city} · {item.availability.availableNow} of {item.availability.activeSlots} free now · {formatMoney(item.hourlyPrice)}/hr</small>
                </span>
                <span className="popular-location-arrow" aria-hidden="true">↗</span>
              </Link>
              <footer className="popular-location-footer">
                <strong>About this location</strong>
                <p>{item.description || `${parkingTypeLabel(item.parkingType)} parking for ${item.vehicleTypes?.join(', ') || 'multiple vehicle types'}.`}</p>
                {item.amenities?.length > 0 && <small>Facilities: {item.amenities.join(' · ')}</small>}
                <Link
                  className="slot-link"
                  to={user ? `/parkings/${item._id}` : '/login'}
                  state={!user ? { from: `/parkings/${item._id}` } : undefined}
                >Book slots <span aria-hidden="true">→</span></Link>
              </footer>
              </div>
            ))}
          </div>
        )}
        </div>
      </section>

      <section className="feature-section" aria-labelledby="benefits-heading">
        <div className="section-heading">
          <p className="home-section-kicker">PARKBAY, MADE FOR YOUR ROUTINE</p>
          <h2 id="benefits-heading">Less searching.<br /><em>More arriving.</em></h2>
          <p className="home-benefits-intro">Useful parking information and a simple booking flow, from search to arrival.</p>
        </div>
        <div className="feature-list">
          {features.map((feature, index) => (
            <article className="feature-row scroll-reveal" style={{ '--reveal-index': index }} key={feature.number}>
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
      <footer className="home-footer">
        <div className="home-footer-brand">
          <Link className="home-footer-logo" to="/" aria-label="ParkBay home">
            <span>P</span>
            <strong>ParkBay</strong>
          </Link>
          <p>Find, reserve, and manage parking with less stress and more clarity.</p>
        </div>
        <div className="home-footer-links">
          <div>
            <strong>Explore</strong>
            <Link to="/">Home</Link>
            <Link to="/parkings">Parking spots</Link>
            <Link to="/register">Create account</Link>
          </div>
          <div>
            <strong>Support</strong>
            <Link to="/login">Log in</Link>
            <Link to="/forgot-password">Forgot password</Link>
            <a href="mailto:support@parkbay.local">Contact support</a>
          </div>
        </div>
        <div className="home-footer-bottom">
          <span>© {new Date().getFullYear()} ParkBay. All rights reserved.</span>
          <span>Made for calmer city arrivals.</span>
        </div>
      </footer>
    </main>
  );
}

export default Home;
