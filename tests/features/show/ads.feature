Feature: Seeing and moving my ads

  @screen @1a/ad-countdown-and-menu
  Scenario: The next ad counts down in the top bar, and its menu runs one
    Given I am live
    And my channel is an Affiliate
    And my ads on Twitch are:
      | what          | is       |
      | Next ad       | in 12:40 |
      | Length        | 1 min 30 |
      | Pre-roll free | 8 min    |
      | Snoozes left  | 2        |
    When I open the dashboard
    Then the dashboard says "Next ad in 12:40"
    When 1 second passes
    Then the dashboard says "Next ad in 12:39"
    When I press "Next ad in 12:39"
    Then "Advertisements" opens
    And it counts down to the next ad as the top bar does
    And these say:
      | what              | says     |
      | Length            | 1 min 30 |
      | Pre-roll free for | 8 min    |
      | Snoozes left      | 2        |
    And I can press:
      | button             |
      | Snooze the next ad |
      | 30 s               |
      | 1 min              |
      | 1 min 30           |
      | 2 min              |
      | 3 min              |
    When I press "1 min 30"
    Then I am asked "Run a 90-second ad now?"
    And ShowSteward isn't asked to do anything
    When I answer "Run ad"
    Then I am told "Ad started · 90 seconds"

  @screen @show/ad-menu-by-keyboard
  Scenario: The ad menu by keyboard, and a snooze from it
    Given I am live
    And my channel is an Affiliate
    And my ads on Twitch are:
      | what         | is       |
      | Next ad      | in 12:40 |
      | Snoozes left | 2        |
    When I press "Next ad in 12:40"
    Then the key "Down" goes through, in this order:
      | button                 |
      | Snooze the next ad     |
      | Run a 30-second ad now |
      | Run a 1-minute ad now  |
    When I press the key "Esc"
    Then "Advertisements" closes
    When I press "Advertisements"
    And I press "2 min"
    Then I am asked "Run a 2-minute ad now?"
    When I answer "Cancel"
    Then ShowSteward isn't asked to do anything
    When I press "Advertisements"
    And I press "Snooze the next ad"
    Then I am told "Next ad snoozed by 5 minutes"

  @screen @show/ad-buttons-say-why-not
  Scenario Outline: The ad timer says how things are, and a button that can't be pressed says why
    Given I am live
    And my channel is an Affiliate
    And my ads on Twitch are:
      | what              | is           |
      | Next ad           | <next ad>    |
      | Snoozes left      | <snoozes>    |
      | Next snooze       | at 20:15     |
      | Next ad I can run | <may run>    |
    When I press "<timer>"
    Then I can't press "<button>", as "<why>"

    Examples:
      | next ad      | snoozes | may run  | timer            | button             | why                                                 |
      | running 1:30 | 2       | at 20:15 | Ad running 1:30  | Snooze the next ad | An ad is running now.                               |
      | running 1:30 | 2       | at 20:15 | Ad running 1:30  | 1 min              | An ad is running now.                               |
      | none         | 2       | now      | No ad scheduled  | Snooze the next ad | Twitch has no ad scheduled to snooze.               |
      | in 12:40     | 0       | now      | Next ad in 12:40 | Snooze the next ad | No snoozes left. Twitch gives you another at 20:15. |
      | in 12:40     | 2       | at 20:15 | Next ad in 12:40 | 1 min              | Twitch lets you run another ad at 20:15.            |

  @screen @show/ad-permission-asked
  Scenario: Without permission, the ad timer asks for it
    Given Twitch has not let ShowSteward "Ads"
    And my channel is an Affiliate
    And I am live
    When I press "Ads"
    Then the page says "ShowSteward needs Twitch's permission to show when the next ad is, snooze it and run one."
    And I can press "Allow on Twitch"
    When I press "Allow on Twitch"
    And I press "Not now"
    Then the page says "Ads are switched off in ShowSteward"
    And I can press "Ask Twitch"

  @core @show/snooze-moves-the-ad
  Scenario: A snooze moves the next ad, and an ad I run makes the next one wait
    Given I am live
    And my ads on Twitch are:
      | what         | is            |
      | Next ad      | in 10 minutes |
      | Snoozes left | 2             |
    When I snooze the next ad
    Then my ads on Twitch are:
      | what         | is            |
      | Next ad      | in 15 minutes |
      | Snoozes left | 1             |
    When I snooze the next ad
    And I snooze the next ad
    Then I am told "You have no snoozes left. Twitch gives you another one later."
    And my ads on Twitch are:
      | what         | is            |
      | Next ad      | in 20 minutes |
      | Snoozes left | 0             |
    When I run an ad of 90 seconds
    Then an ad break of 90 seconds starts
    And my ads on Twitch are:
      | what              | is           |
      | Next ad I can run | in 8 minutes |

  @core @show/snooze-refused
  Scenario Outline: A snooze that can't be done says why
    Given I am live
    And my ads on Twitch are:
      | what         | is            |
      | Next ad      | in 10 minutes |
      | Snoozes left | 2             |
    When <this happens>
    And I snooze the next ad
    Then I am told "<why>"
    And my ads on Twitch are:
      | what         | is            |
      | Next ad      | in 10 minutes |
      | Snoozes left | 2             |

    Examples:
      | this happens            | why                                                                                                                               |
      | my stream ends          | Twitch only snoozes ads while you are live.                                                                                       |
      | Twitch can't be reached | Twitch could not be reached, so ShowSteward cannot tell whether the ad was snoozed. Check the next ad's time before trying again. |
