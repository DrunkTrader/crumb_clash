'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;

// ISO 8601 week in UTC, as 'YYYY-Www'. A week belongs to the year of its Thursday.
const isoWeek = (date) => {
    const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    thursday.setUTCDate(thursday.getUTCDate() + 3 - (thursday.getUTCDay() + 6) % 7);
    const year = thursday.getUTCFullYear();
    const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * DAY_MS)) + 1;
    return year + '-W' + String(week).padStart(2, '0');
};

module.exports = {
    isoWeek
};
