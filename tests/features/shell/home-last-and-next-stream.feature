Feature: Home shows my last stream and my next one

  @screen @9u/recap-ready
  Scenario: My recap is ready on Home, and is kept when I put it away
    Given it is "Monday 21 December 2026 14:00"
    And my last stream was:
      | what          | is                      |
      | Started       | Friday 18 December 2026 |
      | Length        | 3 h 12 min              |
      | New followers | 14                      |
      | Subs          | 9                       |
      | Raids         | 2                       |
      | Alerts played | 41                      |
      | Commands used | 96                      |
    And its recap is ready
    When I open the Home page
    Then "Last stream" says "Your recap is ready"
    And "Last stream" says "Friday 18 December · 3 h 12 min · 14 new followers, 9 subs, 2 raids"
    And the page doesn't say "Last stream:"
    When I press "Dismiss"
    Then I am told "Kept in Recaps"
    And the page doesn't say "Your recap is ready"
    And the page says "Last stream: Friday, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used."
    When I open the Recaps page
    Then the page says "Friday 18 December"

  @screen @shell/recap-opens-from-home
  Scenario: I open my recap from Home, and then it isn't new any more
    Given my last stream was:
      | what    | is                      |
      | Started | Friday 18 December 2026 |
    And its recap is ready
    When I open the Home page
    And I press "Open it"
    Then the recap of "Friday 18 December" opens
    When I open the Home page
    Then the page doesn't say "Your recap is ready"

  @core @shell/recap-stays-put-away
  Scenario: A recap I put away doesn't come back
    Given my last stream was:
      | what    | is                      |
      | Started | Friday 18 December 2026 |
    And its recap is ready
    When I put its recap away
    And ShowSteward restarts
    Then no recap is ready
    And my recaps are:
      | stream             |
      | Friday 18 December |

  @screen @shell/last-stream-line
  Scenario Outline: Home keeps a line about my last stream
    Given it is "<now>"
    And my last stream was:
      | what          | is                      |
      | Started       | Friday 18 December 2026 |
      | Length        | 3 h 12 min              |
      | New followers | 14                      |
      | Alerts played | <alerts>                |
      | Commands used | <commands>              |
    When I open the Home page
    Then the page says "<line>"
    And the page doesn't say "no alerts played"

    Examples:
      | now                             | alerts    | commands  | line                                                                                               |
      | Friday 18 December 2026 23:30   | 41        | 96        | Last stream: today, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used.              |
      | Saturday 19 December 2026 14:00 | 41        | 96        | Last stream: yesterday, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used.          |
      | Monday 21 December 2026 14:00   | 41        | 96        | Last stream: Friday, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used.             |
      | Friday 25 December 2026 14:00   | 41        | 96        | Last stream: Friday 18 December, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used. |
      | Monday 28 December 2026 14:00   | 41        | 96        | Last stream: Friday 18 December, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used. |
      | Monday 21 December 2026 14:00   | not known | not known | Last stream: Friday, 3 h 12 min, 14 new followers.                                                 |

  @screen @9u/next-stream
  Scenario: I get ready for my next stream from Home
    Given it is "Wednesday 23 December 2026 14:00"
    And my next stream on Twitch is:
      | what          | is                              |
      | Starts        | Thursday 24 December 2026 19:00 |
      | Title         | Building the nether hub         |
      | Category      | Minecraft                       |
      | Running order | Minecraft night, with 6 parts   |
    When I open the Home page
    Then "Next stream" says "Tomorrow 19:00"
    And "Next stream" says "Building the nether hub · Minecraft · from your Twitch schedule"
    And "Next stream" says "Running order: Minecraft night, 6 parts"
    And these buttons open:
      | button         | opens                             |
      | Running order  | the running order Minecraft night |
      | Pre-show check | the Pre-show check page           |

  @screen @shell/no-next-stream
  Scenario Outline: Home says when I stream next, or why it can't, and what I can do about it
    Given it is "Wednesday 23 December 2026 14:00"
    And <what is so>
    When I open the Home page
    Then "Next stream" says "<words>"
    And these buttons open:
      | button   | opens           |
      | <button> | the <page> page |

    Examples:
      | what is so                                                   | words                             | button         | page           |
      | my Twitch schedule has "a stream on 23 December at 19:00"    | Today 19:00                       | Pre-show check | Pre-show check |
      | my Twitch schedule has "a stream on 24 December at 19:00"    | Tomorrow 19:00                    | Pre-show check | Pre-show check |
      | my Twitch schedule has "a stream on 28 December at 19:00"    | Monday 19:00                      | Pre-show check | Pre-show check |
      | my Twitch schedule has "a stream on 29 December at 19:00"    | Tuesday 19:00                     | Pre-show check | Pre-show check |
      | my Twitch schedule has "a stream on 30 December at 19:00"    | Wednesday 30 December, 19:00      | Pre-show check | Pre-show check |
      | my Twitch schedule has "a stream on 6 January 2027 at 19:00" | Wednesday 6 January, 19:00        | Pre-show check | Pre-show check |
      | my Twitch schedule has "nothing"                             | No stream on your Twitch schedule | Add one        | Schedule       |
      | my Twitch schedule has "a holiday until 4 January 2027"      | On holiday until Monday 4 January | Schedule       | Schedule       |
      | I am not signed in to Twitch                                 | No Twitch channel is signed in    | Twitch         | Twitch         |
