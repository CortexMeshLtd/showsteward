Feature: Sending a test from the dashboard, and Test mode

  @screen @3/test-menu-list
  Scenario: What I can send
    Given I am not live
    And I have no shows
    When I press "Test" on "the dashboard"
    Then the menu has:
      | choice       |
      | Follow       |
      | Subscription |
      | Resub        |
      | Gift subs    |
      | Cheer        |
      | Raid         |
      | Donation     |
      | A sound      |
      | Chat lines   |
      | Rehearse     |
    And "Test mode" says "Nothing is sent to Twitch"
    When my stream starts
    Then I can press "Follow"
    And the page has no "Rehearse"
    When I press "Chat lines"
    Then I am told "Test chat lines added"

  @core @3/test-menu-sends-alerts @3/tests-one-after-another
  Scenario: Tests sent quickly play in turn, and nothing goes to Twitch
    When I send these tests at once:
      | test     |
      | follow   |
      | sub      |
      | resub    |
      | gift     |
      | cheer    |
      | raid     |
      | donation |
    Then the alerts play in this order:
      | alert    |
      | follow   |
      | sub      |
      | resub    |
      | gift     |
      | cheer    |
      | raid     |
      | donation |
    And each starts as the one before it finishes
    And nothing is sent to Twitch

  @core @overlays/test-chat-lines
  Scenario: Made-up chat lines
    When I send the test "Chat lines"
    Then the Chat panel has 5 test lines
    And the Chat panel says "mossy_owl"
    And viewers don't see "mossy_owl"
    And nothing is sent to Twitch

  @core @real-overlay @3/follow-card-marquee @3/chime-moves-obs-meter
  Scenario: The follow card in Marquee
    Given the theme "Marquee" is on stream
    When I send a test follow
    Then on stream, "Alerts" has:
      | what | is              |
      | Card | bulbs round it  |
      | Name | chunky capitals |
      | Font | Bungee          |
    And viewers can hear "Soft chime"
    When 5 seconds pass
    Then on stream, "Alerts" is showing
    When 2 seconds pass
    Then nothing shows on stream

  @core @3/each-test-own-card
  Scenario: Each test has a card of its own
    Given the theme "Marquee" is on stream
    When I send these tests at once:
      | test  |
      | sub   |
      | resub |
      | gift  |
      | cheer |
      | raid  |
    And all the alerts have played
    Then viewers saw 5 different cards
    And the card of the gift test says "Gifted" and how many subs

  @core @real-overlay @overlays/card-fits-the-name
  Scenario Outline: The follow card is as wide as the name
    Given the theme "Marquee" is on stream
    When follow alerts play for "<wide>" and "<narrow>"
    Then the card for "<wide>" is wider than the card for "<narrow>"

    Examples:
      | wide                      | narrow     |
      | Kettle_Kat                | Kit        |
      | TheLegendaryCreeperFriend | Kettle_Kat |

  @screen @3/test-mode-banner
  Scenario: Turning Test mode on and off
    When I press "Test" on "the dashboard"
    And I turn on "Test mode"
    Then the dashboard says "Test mode is on. Alerts and commands play, but nothing is sent to Twitch."
    When I press "Turn off"
    Then the page doesn't say "Test mode is on. Alerts and commands play, but nothing is sent to Twitch."
    When I press "Test" on "the dashboard"
    Then "Test mode" is off

  @core @overlays/command-in-test-mode
  Scenario: In Test mode all plays, nothing goes to Twitch, and it is never left on
    Given I have the command "!hype", with:
      | what              | is         |
      | Reply in chat     | Hype!      |
      | Play an animation | Hype burst |
    And the follow alert has:
      | what          | is                 |
      | Reply in chat | Thank you, {user}! |
    And "Test mode" is on
    When Rookwood follows me
    Then Rookwood's follow alert plays
    And nothing is sent to Twitch
    When all the alerts have played
    And Kettle_Kat says "!hype" in chat
    Then the animation "Hype burst" plays
    And nothing is sent to Twitch
    When ShowSteward restarts
    Then "Test mode" is off
    When Kettle_Kat says "!hype" in chat
    Then the animation "Hype burst" plays
    And ShowSteward says "Hype!" in chat
