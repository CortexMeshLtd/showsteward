Feature: Rules that need a look

  @screen @8b/missing-step-and-rule-delete
  Scenario: A step I don't have, and deleting a rule that another one runs
    Given I have the rule "Old raid", with:
      | what  | is                                 |
      | Steps | one that comes from something gone |
    And I have the rule "Boss music"
    And I have the rule "Raid night", with:
      | what     | is         |
      | Run rule | Boss music |
    When I open the Automation page
    Then "Old raid" says "Step 1 is missing"
    And "Boss music" doesn't say "is missing"
    When I choose "Delete" in the menu of "Boss music"
    Then I am asked "Delete Boss music?"
    And the question says '"Raid night" runs it, and that step will stop working.'
    When I answer "Keep it"
    And I open the rule "Boss music"
    And I press "Duplicate"
    Then I am told 'Copied as "Boss music 2"'
    When I press "Delete"
    Then I am asked "Delete Boss music 2?"
    And the message is still there, in front of the question
