'use client';
import type { Itinerary } from '@rental/types';
import { Clock, MapPin, Printer } from 'lucide-react';
export function ItineraryView({ plan }: { plan: Itinerary }) {
  return (
    <article className="itinerary-detail">
      {plan.coverImage && <img src={plan.coverImage} alt={plan.title} className="itinerary-hero" />}
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            {plan.visibility === 'BOOKING' ? 'YOUR PRIVATE TRAVEL PLAN' : 'A JOURNEY WORTH MAKING'}
          </div>
          <h1 className="page-title">{plan.title}</h1>
          <p className="page-subtitle">
            {plan.destination}, {plan.country} · {plan.days.length} day
            {plan.days.length === 1 ? '' : 's'}
          </p>
        </div>
        <button className="button button-outline print-action" onClick={() => window.print()}>
          <Printer size={16} />
          Print itinerary
        </button>
      </div>
      <p className="itinerary-summary">{plan.summary}</p>
      <p className="page-subtitle">Activity times are local to their listed locations.</p>
      {plan.days.map((day, index) => (
        <section className="itinerary-day-view" key={day.id || index}>
          <div className="day-marker">DAY {day.dayNumber || index + 1}</div>
          <h2>{day.title}</h2>
          {day.description && <p className="page-subtitle">{day.description}</p>}
          <div className="activity-timeline">
            {day.activities.map((activity, i) => (
              <div className="timeline-item" key={activity.id || i}>
                <div className="timeline-time">{activity.time || 'Flexible'}</div>
                <div>
                  <h3>{activity.title}</h3>
                  <div className="itinerary-meta">
                    {activity.location && (
                      <span>
                        <MapPin size={13} />
                        {activity.location}
                      </span>
                    )}
                    {activity.durationMinutes && (
                      <span>
                        <Clock size={13} />
                        {activity.durationMinutes} min
                      </span>
                    )}
                  </div>
                  {activity.description && <p>{activity.description}</p>}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </article>
  );
}
