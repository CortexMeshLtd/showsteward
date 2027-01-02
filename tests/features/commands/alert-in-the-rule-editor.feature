Feature: Changing an alert in the rule editor

  @screen @8a/alert-check-opens-rule-editor @8a/alert-changed-in-rule-editor
  Scenario: I give an alert a check, and later make it plain again
    Given I have the alert "Cheer" open
    When I open "Advanced"
    And I press "Add a check"
    Then the rule editor opens on "Cheer"
    And "Add a check" opens
    And the page says "If you change something here that its form can't show, the alert can only be changed here from then on."
    When I press "The stream is live (or offline)"
    And I press "Save"
    Then I am asked "Save this change to Cheer alert?"
    And the question says "If the alert editor can't show it, Cheer alert is changed here from now on, and the alert editor only shows it. Reset to built-in in the alert editor makes it a plain alert again."
    When I answer "Save here"
    Then I am told "Cheer alert is now changed here"
    When I press "Back"
    Then the page says "Changed in the rule editor"
    And I can't change "Cheer" in its form
    When I press "Reset to built-in"
    Then I can change "Cheer" in its form

  @screen @8a/unchanged-alert-stays-editable
  Scenario: Only looking at an alert in the rule editor changes nothing
    Given I have the alert "Follow" open
    When I open "Advanced"
    And I press "Open in the rule editor"
    Then the rule editor opens on "Follow"
    And ShowSteward isn't asked to do anything
    When I press "Back"
    Then I can change "Follow" in its form
    And ShowSteward isn't asked to do anything

  @core @commands/alert-with-a-check
  Scenario: An alert follows a check I gave it
    Given I am not live
    And the cheer alert has:
      | what  | is                 |
      | Check | The stream is live |
    When Kettle_Kat cheers 100 bits
    Then Kettle_Kat's cheer alert doesn't play
    When my stream starts
    And Rookwood cheers 100 bits
    Then Rookwood's cheer alert plays
