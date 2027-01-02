Feature: A settings file that is damaged

  @screen @1/damaged-settings-file @shell/damaged-details @shell/damaged-not-affected @shell/other-ways-from-damage
  Scenario: I am told before anything else, with what it touched and what I can do
    Given it is "18 December 2026 09:00"
    And the last good backup is from "17 December 2026 at 23:12"
    And the file "rules.json" is damaged
    When I start ShowSteward
    And I open the dashboard
    Then the page has, in this order:
      | what                                   |
      | Your settings are safe: we kept a copy |
      | Not affected:                          |
      | Twitch sign-in                         |
      | Animations and sounds                  |
      | Restore the last good backup           |
      | Suggested                              |
      | Start fresh                            |
    And the page says "Thursday 17 December 2026, 23:12"
    And "Restore the last good backup" is chosen
    When I press "Details"
    Then the page says:
      | words                                             |
      | rules.json: the file was cut short or garbled     |
      | damaged copy saved as rules.corrupt-20261218T0900 |
    And these buttons open:
      | button                | opens                                            |
      | Choose another backup | the Restore from a backup page                   |
      | Open the folder       | the folder with the damaged file and the backups |

  @screen @shell/damaged-choice-said
  Scenario Outline: Carrying on with "<choice>"
    Given the last good backup is from "16 December 2026 at 23:12"
    And the file "rules.json" is damaged
    When I start ShowSteward
    And I open the dashboard
    And I choose "<choice>"
    And I press "Continue"
    Then I am told "<told>"
    And the dashboard has its panels

    Examples:
      | choice                       | told                                        |
      | Restore the last good backup | Your settings were put back from the backup |
      | Start fresh                  | Those settings start fresh                  |

  @screen @shell/damaged-without-backup
  Scenario: There is no good backup
    Given I have no backups
    And the file "rules.json" is damaged
    When I start ShowSteward
    And I open the dashboard
    Then the page has no "Restore the last good backup"
    And "Start fresh" is chosen
    And the page says "There was no good backup, so those parts start from how ShowSteward first set them up."

  @core @shell/alerts-without-backup
  Scenario: With no good backup, ShowSteward's own alerts are there again
    Given I have no backups
    And the file "rules.json" is damaged
    When I start ShowSteward
    And I send a test follow
    Then viewers see "New follower"

  @core @shell/damaged-choice-kept @shell/damaged-file-is-kept
  Scenario Outline: What "<choice>" leaves me with
    Given I am signed in to Twitch
    And the counter "Deaths" is at 7
    And the follow alert says "Hello again" in the last good backup
    And the file "rules.json" is damaged
    When I start ShowSteward
    And I choose "<choice>" and continue
    Then the counter "Deaths" is at 7
    And I am signed in to Twitch
    And the damaged file is still in my settings folder
    When I send a test follow
    Then viewers see "<words>"

    Examples:
      | choice                       | words        |
      | Restore the last good backup | Hello again  |
      | Start fresh                  | New follower |
