Feature: An animation is changed somewhere else while I have it open

  Background:
    Given I have the animation "My text pop", with:
      | what  | is    |
      | Words | First |

  @screen @17/changed-elsewhere
  Scenario: I am only asked which one to keep when I have typed something
    Given I have the animation "My text pop" open
    When the animation "My text pop" is saved with "Second" in another window
    Then "HTML" has the words "Second"
    And I am not asked anything
    When I type "Mine" in "HTML"
    And the animation "My text pop" is saved with "Third" in another window
    Then the page says "This animation was changed somewhere else"
    And I can press "Show the newer one"
    And I can press "Keep mine"
    And I can't press "Save"
    When I press "Show the newer one"
    Then "HTML" has the words "Third"
    And the page says "Everything is saved"
    When I type "Mine" in "HTML"
    And the animation "My text pop" is saved with "Fourth" in another window
    And I press "Keep mine"
    Then "HTML" has the words "Mine"
    And I can press "Save"

  @core @animations/never-saved-over
  Scenario: A save never goes over one I haven't seen, and neither is lost
    Given I have the animation "My text pop" open
    When the animation "My text pop" is saved with "Theirs" in another window
    And I save the animation "My text pop" with "Mine"
    Then I am told "This animation was changed somewhere else since it was opened, so it was not saved over."
    And the animation "My text pop" has these versions:
      | version | words  |
      | 1       | First  |
      | 2       | Theirs |
    When I save the animation "My text pop" with "Mine" over the newer one
    Then the animation "My text pop" has these versions:
      | version | words  |
      | 1       | First  |
      | 2       | Theirs |
      | 3       | Mine   |
