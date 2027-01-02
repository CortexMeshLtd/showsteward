Feature: Catching up on held alerts in one

  @core @2b/catch-up-on-held-alerts
  Scenario: One alert for everything I missed, and the rest on its own after it
    Given the channel reward "Hydrate" plays an alert
    And alerts are held
    And Kettle_Kat followed me
    And SubSam subscribed at tier 1
    And Rookwood cheered 100 bits
    And Rookwood cheered 400 bits
    And VipVera redeemed "Hydrate"
    When I press "Catch up in one"
    Then the catch-up alert plays
    And the alert on stream says:
      | words      |
      | 1 follower |
      | 1 sub      |
      | 500 bits   |
    And viewers see "Kettle_Kat, SubSam and Rookwood"
    And VipVera's reward alert is waiting
    And Activity says "Catch-up · 1 follow, 1 sub and 500 bits"
    When the catch-up alert finishes
    And 2 seconds pass
    Then VipVera's reward alert plays

  @core @alerts/catch-up-names-six
  Scenario: More people than fit in a catch-up, and replaying one of them
    Given alerts are held
    And Kettle_Kat followed me
    And 8 people followed me within 1 minute
    When I press "Catch up in one"
    Then viewers see "9 followers"
    And the alert on stream names 6 people
    And viewers see "and 3 more"
    When all the alerts have played
    And I replay Kettle_Kat's follow alert
    Then Kettle_Kat's follow alert plays

  @core @alerts/catch-up-private-donor
  Scenario: People who asked to stay private aren't named
    Given alerts are held
    And Ko-fi is connected
    And Kettle_Kat asked to stay private
    And Rookwood asked to stay private
    And Kettle_Kat gifted 1 sub
    And Rookwood donated £5.00 on Ko-fi
    When I press "Catch up in one"
    Then the alert on stream says:
      | words        |
      | 1 gifted sub |
      | 1 donation   |
    And viewers don't see "Kettle_Kat"
    And viewers don't see "Rookwood"

  @core @alerts/catch-up-switched-off
  Scenario: Catching up with the Catch-up alert switched off
    Given the catch-up alert is off
    And alerts are held
    And Kettle_Kat followed me
    And SubSam subscribed at tier 1
    When I press "Catch up in one"
    Then Kettle_Kat's follow alert plays
    And SubSam's sub alert is waiting
    And I am told "The Catch-up alert is turned off, so the held alerts play one by one. Turn it on in Alerts to catch up in one."

  @core @alerts/nothing-to-catch-up
  Scenario: A rule catches up when only a reward was held
    Given the channel reward "Hydrate" plays an alert
    And I have the rule "Back again", with:
      | what                 | is              |
      | Let held alerts play | Catch up in one |
    And alerts are held
    And VipVera redeemed "Hydrate"
    When the rule "Back again" runs
    Then VipVera's reward alert plays
    And the rule's run says "1 held alert plays one by one. Nothing held goes into a catch-up (raids, rewards and tests play on their own), so the held alerts play one by one."

  @core @alerts/rule-lets-held-play
  Scenario Outline: A rule lets held alerts play as I set it
    Given "Letting held alerts play" is set to "<choice>"
    And I have the rule "Back again", with:
      | what                 | is                     |
      | Let held alerts play | As set in Taking turns |
    And alerts are held
    And <number> people followed me within 1 minute
    When the rule "Back again" runs
    Then the <alert> alert plays
    And <waiting> alerts are waiting

    Examples:
      | choice                                                | number | alert    | waiting |
      | Catch up in one when 3 or more are held (recommended) | 2      | follow   | 1       |
      | Catch up in one when 3 or more are held (recommended) | 3      | catch-up | 0       |
      | Play them one by one                                  | 3      | follow   | 2       |

  @core @alerts/catch-up-past-five-hundred
  Scenario: More than 500 alerts while I was away
    Given alerts are held
    And 500 people followed me within 2 hours
    And Kettle_Kat followed me
    When I press "Catch up in one"
    Then viewers see "501 followers"

  @core @alerts/one-by-one-past-five-hundred
  Scenario: Playing more than 500 held alerts one by one
    Given alerts are held
    And 500 people followed me within 2 hours
    And Kettle_Kat followed me
    When I press "Play them one by one"
    Then the follow alert plays
    And 499 alerts are waiting
    And Kettle_Kat's follow alert isn't waiting

  @screen @alerts/past-five-hundred-says-so
  Scenario: The dashboard warns me past 500
    Given alerts are held
    And 500 people followed me within 2 hours
    And the dashboard is open
    When Kettle_Kat follows me
    Then the page says 'ShowSteward holds up to 500 alerts on their own. The one after that counts in "Catch up in one" but cannot play one by one.'

  @screen @2b/catch-up-folds-the-rest
  Scenario: A big catch-up doesn't fill Activity, and each one in it can be replayed
    Given alerts are held
    And Kettle_Kat followed me
    And 6 people followed me within 1 minute
    And the dashboard is open
    When I press "Catch up in one"
    Then I am told "Catching up: 7 alerts in one"
    And 4 lines of Activity say "In the catch-up"
    And 0 lines of Activity say "Kettle_Kat"
    And the page says "and 3 more in the catch-up"
    When I press "Show" on "and 3 more in the catch-up"
    Then 7 lines of Activity say "In the catch-up"
    And 7 lines of Activity say "Replay"
    And 1 line of Activity says "Kettle_Kat followed"
    When I press "Hide" on "and 3 more in the catch-up"
    Then 4 lines of Activity say "In the catch-up"
    And 0 lines of Activity say "Kettle_Kat"
