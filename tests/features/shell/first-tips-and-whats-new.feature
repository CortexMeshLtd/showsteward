Feature: Tips the first time, and what's new after an update

  @screen @1/first-time-tips @shell/tips-in-order
  Scenario: Three tips the first time, once
    Given I have never opened the dashboard before
    When I open the dashboard
    Then a tip points at "the pill at the top"
    And the page says "1 of 3"
    And I can press "Skip tips"
    When I press "Next"
    Then a tip points at "Test"
    When I press "Next"
    Then a tip points at "Open Studio (settings and editors)"
    And the page says "3 of 3"
    And the page has no "Skip tips"
    When I press "Done"
    And I open the dashboard again
    Then the dashboard shows no tips

  @screen @shell/tips-stay-away @shell/tips-shown-again @shell/tips-back-on-dashboard
  Scenario: Skipping the tips, and asking for them again
    Given I am signed in to Twitch as "comedymonkey"
    And I have never opened the dashboard before
    When I open the dashboard
    And I press "Skip tips"
    And I press "Hide" on "Sent as comedymonkey."
    And I open the dashboard again
    Then the dashboard shows no tips
    And the Chat panel doesn't say "Sent as comedymonkey."
    When I open the General page
    And I press "Show tips again"
    Then I am told "The tips and hidden notes show again"
    When I open the dashboard
    Then a tip points at "the pill at the top"
    And the Chat panel says "Sent as comedymonkey."
    When I press the key "Esc"
    And I open the dashboard again
    Then the dashboard shows no tips

  @screen @shell/tip-without-its-button
  Scenario: A tip whose button isn't there is passed over
    Given I have never opened the dashboard before
    And the dashboard has no "Test"
    When I open the dashboard
    And I press "Next"
    Then a tip points at "Open Studio (settings and editors)"

  @screen @1/whats-new-after-update @shell/whats-new-says @shell/whats-new-buttons
  Scenario Outline: What's new shows once after an update to <now>, however I leave it
    Given I last used ShowSteward "<before>"
    When I open the dashboard of ShowSteward "<now>"
    Then the dashboard says:
      | words                                                    |
      | Updated: here's what's new                               |
      | <now>                                                    |
      | Your layout, alerts, queue and sign-ins were kept.       |
    When <I leave it>
    And I open the dashboard again
    Then the dashboard doesn't say "Updated: here's what's new"

    Examples:
      | before       | now          | I leave it              |
      | 2.1.0        | 2.2.0        | I press "Got it"        |
      | 2.1.0-beta.1 | 2.1.0-beta.2 | I press the key "Esc"   |
      | 2.1.0-beta.2 | 2.1.0        | I close the dashboard   |

  @screen @shell/all-changes-in-my-browser
  Scenario: Reading everything that changed
    Given I last used ShowSteward "2.1.0"
    When I open the dashboard of ShowSteward "2.2.0"
    And I press "All changes"
    Then "showsteward.com/whats-new" opens in my browser
    And the dashboard says "Updated: here's what's new"

  @screen @shell/nothing-new-first-time
  Scenario Outline: Nothing is new <when>
    Given I last used ShowSteward "<before>"
    When I open the dashboard of ShowSteward "<now>"
    Then the dashboard doesn't say "Updated: here's what's new"

    Examples:
      | when            | before | now   |
      | in an older one | 2.2.0  | 2.1.0 |
      | the first time  | never  | 2.2.0 |
