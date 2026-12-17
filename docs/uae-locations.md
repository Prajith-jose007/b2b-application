# UAE locations and room counts

In **Admin → Listings → Add listing/Edit**, new listings default to United Arab Emirates, Dubai, AED, and `Asia/Dubai`. Existing listings load their saved country, currency, coordinates, and time zone. Changing currency does not convert an entered amount; enter the intended price in the selected currency.

Country and city inputs allow custom locations. UAE city suggestions cover Dubai, Abu Dhabi, Sharjah, Ajman, Ras Al Khaimah, Fujairah, Umm Al Quwain, and Al Ain. The seven emirates are documented by the [UAE government](https://u.ae/en/about-the-uae/the-seven-emirates). Al Ain is a city within Abu Dhabi, rather than an additional emirate.

The optional **Area / neighbourhood** field has curated suggestions for Dubai and Abu Dhabi, and accepts other neighbourhoods. Dubai suggestions follow [Visit Dubai's neighbourhood guide](https://www.visitdubai.com/en/explore-dubai/dubai-neighbourhoods) and [places directory](https://www.visitdubai.com/places-to-visit). Abu Dhabi suggestions draw from [Experience Abu Dhabi's islands](https://visitabudhabi.ae/en/where-to-go/islands/) and the [Abu Dhabi Residents Office area guide](https://www.adro.gov.ae/en/Living-in-Abu-Dhabi/Where-To-Live). These suggestions are not an exhaustive location directory. Suggested map pins are approximate city-centre defaults, not geocoded property addresses; verify and adjust the coordinates.

**Rooms & capacity** contains guest capacity, bedrooms, beds, and bathrooms. Zero bedrooms represents a studio and remains zero when edited. Room-type categories were not added. Public cards/details show counts, and guest filters support bedrooms, beds, and bathrooms. Bedroom filter 0 means studios; positive values mean at least that many bedrooms.

Guest search matches city, country, title, and neighbourhood. UAE aliases are accepted for search. Country and currency filters can narrow results; price filtering/sorting requires an explicit currency to avoid comparing AED and USD as interchangeable amounts. Quote breakdowns, listing prices, native screens, host earnings, and administrator captured totals use the stored currency. Earnings/captured totals are grouped by currency; no currency conversion is performed.

A listing with reservations or date-specific rates cannot switch currency, because doing so would reinterpret historical pricing. Use a separate listing for another currency. The migration adds an optional neighbourhood value with an empty default and preserves existing listings. This feature does not replace sample US listings or invent UAE accommodation inventory: create your own listings through the editor.

Tax, live marketplace-payment availability, and production market policies still require operator configuration and verification as described in the runbook.
