Feature: The Studio's Home page greets me and says how things are

  @screen @9u/home-greeting
  Scenario Outline: Home greets me by the time of day
    Given <who>
    And it is "<time>"
    When I open the Home page
    Then the page's title is "<greeting>"

    Examples:
      | who                                     | time  | greeting                     |
      | I signed in to Twitch as "comedymonkey" | 04:59 | Good evening, comedymonkey   |
      | I signed in to Twitch as "comedymonkey" | 05:00 | Good morning, comedymonkey   |
      | I signed in to Twitch as "comedymonkey" | 11:59 | Good morning, comedymonkey   |
      | I signed in to Twitch as "comedymonkey" | 12:00 | Good afternoon, comedymonkey |
      | I signed in to Twitch as "comedymonkey" | 17:59 | Good afternoon, comedymonkey |
      | I signed in to Twitch as "comedymonkey" | 18:00 | Good evening, comedymonkey   |
      | I am not signed in to Twitch            | 14:00 | Good afternoon               |

  @screen @shell/ready-or-what-needs-a-look
  Scenario Outline: Home sums up what needs a look
    Given "Needs attention" has:
      | problems   | warnings   | updates   |
      | <problems> | <warnings> | <updates> |
    When I open the Home page
    Then the page says "<words>"

    Examples:
      | problems | warnings | updates | words                                                                            |
      | 0        | 0        | 0       | Everything is ready for your next stream.                                        |
      | 0        | 0        | 1       | Everything is ready for your next stream.                                        |
      | 0        | 1        | 0       | Everything is ready for your next stream. One small thing could do with a look.  |
      | 0        | 2        | 1       | Everything is ready for your next stream. Two small things could do with a look. |
      | 1        | 0        | 0       | One thing needs a look before your next stream.                                  |
      | 1        | 1        | 0       | Two things need a look before your next stream.                                  |

  @screen @shell/home-when-nothing-answers
  Scenario: Home says so when it can't check anything
    Given ShowSteward doesn't answer the page
    When I open the Home page
    Then the page says "ShowSteward's background service isn't answering, so nothing can be checked. It keeps trying."
    And the page doesn't say "Everything is ready"
    And the page doesn't say "Nothing needs a look."
    And the page doesn't say "all working"

  @screen @9u/shortcuts-open-pages @9/home-heading-order
  Scenario: Home's headings, shortcuts and columns
    Given my last stream was:
      | what    | is                      |
      | Started | Friday 18 December 2026 |
    And its recap is ready
    And the theme "Marquee" is on stream
    And the Studio is 1920 by 1080
    When I open the Home page
    Then the page's columns are:
      | left            | right         |
      | Last stream     | Shortcuts     |
      | Next stream     | What's set up |
      | Needs attention |               |
    And everything starts right under the page's title
    And "Change your overlay" says "Theme: Marquee."
    And these buttons open:
      | button              | opens                                |
      | Set up an alert     | the Alerts page                      |
      | Add a command       | a new command                        |
      | Change your overlay | the Overlay layouts page             |
      | Make an animation   | the folders of animations, in Themes |
    When the Studio is 1000 by 700
    Then the page's columns are:
      | only            |
      | Last stream     |
      | Next stream     |
      | Needs attention |
      | Shortcuts       |
      | What's set up   |
    And the page's headings are:
      | level | heading             |
      | 1     | the greeting        |
      | 2     | Last stream         |
      | 2     | Next stream         |
      | 2     | Needs attention     |
      | 2     | Shortcuts           |
      | 3     | Set up an alert     |
      | 3     | Add a command       |
      | 3     | Change your overlay |
      | 3     | Make an animation   |
      | 2     | What's set up       |
    When I press "Dismiss"
    Then the page's headings are:
      | level | heading             |
      | 1     | the greeting        |
      | 2     | Next stream         |
      | 2     | Needs attention     |
      | 2     | Shortcuts           |
      | 3     | Set up an alert     |
      | 3     | Add a command       |
      | 3     | Change your overlay |
      | 3     | Make an animation   |
      | 2     | What's set up       |
    When I put the theme "Bramble" on stream
    Then "Change your overlay" says "Theme: Bramble."
