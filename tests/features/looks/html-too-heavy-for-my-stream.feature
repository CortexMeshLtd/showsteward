Feature: HTML that is too heavy can't spoil my stream

  Background:
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "Goal bar"
    And on stream, "Goal bar" says "Nether fund, £35 of £100"

  @core @86/too-heavy-taken-off
  Scenario: HTML that slows OBS is swapped for the built-in one by itself, and again if it is still slow
    When the HTML of "Goal bar" slows OBS for 8 seconds
    And 10 seconds pass
    Then on stream, "Goal bar" is drawn with "my own HTML"
    When the HTML of "Goal bar" slows OBS for 17 seconds
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    And on stream, "Goal bar" says "Nether fund, £35 of £100"
    When I press "Try it again now"
    Then on stream, "Goal bar" is drawn with "my own HTML"
    When the HTML of "Goal bar" slows OBS for 17 seconds
    Then on stream, "Goal bar" is drawn with "the built-in HTML"

  @screen @looks/only-the-slow-one-goes
  Scenario: Only the widget that slows my stream loses its HTML
    Given my theme "My Marquee" has my own HTML for "Chat"
    When the HTML of "Goal bar" slows OBS for 20 seconds
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    And on stream, "Chat" is drawn with "my own HTML"
    When Kettle_Kat says "hello" in chat
    And the HTML of "Chat" slows OBS for 20 seconds
    Then on stream, "Chat" is drawn with "the built-in HTML"
    And on stream, "Chat" says "hello"

  @screen @looks/slow-now-and-then
  Scenario Outline: A stutter now and then, or a slow computer, isn't blamed on my HTML
    When OBS is slow "<when>"
    Then on stream, "Goal bar" is drawn with "<HTML>"

    Examples:
      | when                                                        | HTML              |
      | for 4 seconds of every minute while my goal bar shows       | my own HTML       |
      | for 5 seconds of every 10, for some minutes, while it shows | the built-in HTML |
      | for a minute, whether or not my goal bar shows              | my own HTML       |
      | on and off for a minute and a half, while a game loads      | my own HTML       |

  @core @looks/slow-html-stays-off
  Scenario: HTML that was too slow stays off until I try it again or change it
    Given my overlay is open in OBS
    When a browser tab with my overlay in it is slow for 1 minute
    Then on stream, "Goal bar" is drawn with "my own HTML"
    When the HTML of "Goal bar" slows OBS for 17 seconds
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    When ShowSteward restarts
    Then on stream, "Goal bar" is drawn with "the built-in HTML"
    When I press "Try it again now"
    Then on stream, "Goal bar" is drawn with "my own HTML"
    When the HTML of "Goal bar" slows OBS for 17 seconds
    And I change the HTML of "Goal bar" in "My Marquee" to "one with a smaller blur"
    And I save the theme "My Marquee"
    Then on stream, "Goal bar" is drawn with "one with a smaller blur"

  @screen @looks/where-slow-html-is-told
  Scenario: Everywhere I look, I am told why my HTML was switched off
    Given my HTML for "Goal bar" has the trouble "OBS drew about 14 frames a second"
    When I open the settings of the widget "Goal bar"
    Then the page says "Its HTML was slowing your stream, so the built-in one is showing"
    When I open the Diagnostics page
    Then the page says "The HTML for the goal bar in My Marquee was slowing your stream"
    When I open the dashboard
    And I press "Connections: what ShowSteward is connected to"
    Then the dashboard says "Goal bar went back to the built-in HTML"
    When I open the Home page
    Then the page says "The HTML for the goal bar in My Marquee was slowing your stream"
    When I press "See why"
    Then the theme "My Marquee" opens at "Goal bar"
    And the page says:
      | words                                                            |
      | Its HTML was slowing your stream, so the built-in one is showing |
      | 14 while Goal bar was showing                                    |

  @screen @looks/other-ways-html-fails
  Scenario: HTML that stops or can't be drawn gives way too, and comes back only once it can be drawn
    Given my theme "My Marquee" has my own HTML for "Chat"
    When the HTML of "Chat" stops answering
    And the HTML of "Goal bar" can't be drawn
    Then on stream, "Chat" is drawn with "the built-in HTML"
    And on stream, "Goal bar" is drawn with "the built-in HTML"
    When the HTML of "Goal bar" can be drawn
    Then on stream, "Goal bar" is drawn with "my own HTML"

  @screen @looks/told-how-html-failed
  Scenario Outline: The widget's settings, or the page of its HTML, say how it failed
    Given my HTML for "<widget>" has the trouble "<it>"
    When I open <place>
    Then the page says "<words>"

    Examples:
      | widget   | it                             | place                                  | words                                                                  |
      | Goal bar | it slowed OBS                  | the HTML of "Goal bar" in "My Marquee" | Its HTML was slowing your stream, so the built-in one is showing       |
      | Chat     | it slowed OBS                  | the settings of the widget "Chat"      | Its HTML was slowing your stream, so the built-in one is showing       |
      | Goal bar | it stopped answering           | the settings of the widget "Goal bar"  | Its HTML stopped answering, so the built-in one is showing             |
      | Goal bar | it couldn't be drawn           | the settings of the widget "Goal bar"  | Its HTML couldn't be drawn, so the built-in one is showing             |
      | Alerts   | it made my overlay stand still | the HTML of "Alerts" in "My Marquee"   | Its HTML made your whole overlay stand still, so it is switched off    |
      | Alerts   | it made my overlay stand still | the HTML of "Alerts" in "My Marquee"   | If your overlay in OBS still doesn't move, refresh its browser source. |

  @core @looks/html-that-stops-the-overlay
  Scenario: HTML that makes the whole overlay stand still is switched off
    Given my overlay is open in OBS
    And my theme "My Marquee" has my own HTML for "Alerts"
    And Kettle_Kat's follow alert is playing
    When the HTML of "Alerts" makes my overlay stand still for 15 seconds
    And my overlay opens in OBS
    And SubSam subscribes at tier 1
    Then SubSam's sub alert plays
    And on stream, "Alerts" is drawn with "the built-in HTML"

  @by-hand @to-build @looks/too-heavy-in-real-obs
  Scenario: A real OBS drops HTML that is much too heavy
    Given my goal bar's HTML has 30 big blurs that never stop moving
    When I save it with OBS open
    Then within 20 seconds OBS shows the built-in goal bar by itself
    And the rest of my stream is smooth again
