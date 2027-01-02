Feature: Approving each alert before it plays

  @core @2b/approve-each-alert
  Scenario: Accepting one, rejecting one and never answering one
    Given "Approve each alert" is on
    And "Longest an alert may wait" is set to "5 minutes"
    When Kettle_Kat follows me
    Then nothing shows on stream
    And Kettle_Kat's follow alert is waiting for my approval
    When I accept Kettle_Kat's follow alert
    Then Kettle_Kat's follow alert plays
    When Rookwood follows me
    And I reject Rookwood's follow alert
    And all the alerts have played
    Then Rookwood's follow alert doesn't play
    And Activity says "Rookwood followed"
    When SubSam follows me
    And 5 minutes pass
    Then SubSam's follow alert doesn't play
    And 0 alerts are waiting
    When I send a test follow
    Then the follow alert plays

  @core @alerts/rejected-not-in-catch-up
  Scenario: A rejected alert isn't in the catch-up
    Given alerts are held
    And "Approve each alert" is on
    And Kettle_Kat followed me
    And SubSam subscribed at tier 1
    When I reject Kettle_Kat's follow alert
    And I press "Catch up in one"
    Then the catch-up alert is waiting for my approval
    And nothing shows on stream
    When I accept the catch-up alert
    Then viewers see "1 sub"
    And viewers don't see "1 follower"
    And viewers don't see "Kettle_Kat"

  @screen @alerts/many-waiting-for-approval
  Scenario: Alerts waiting for my approval on the dashboard
    Given the dashboard is open
    And "Approve each alert" is on
    When Kettle_Kat follows me
    And Rookwood follows me
    Then the list "Waiting for your approval" has:
      | line                                       |
      | Waiting for you: Follow alert · Kettle_Kat |
      | Waiting for you: Follow alert · Rookwood   |
    And I can press these on every line of the list:
      | button |
      | Accept |
      | Reject |
    When 1 second passes
    Then I am told nothing
    When 3 people follow me within 10 seconds
    Then I can accept 3 of them
    And the page says "and 2 more waiting for you"

  @screen @alerts/approval-switch-on-taking-turns
  Scenario: Where to turn approving on
    Given I have just installed ShowSteward
    When I open the Taking turns page
    Then "Approve each alert" is off
