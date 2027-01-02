Feature: Going back to an earlier version of an animation

  Background:
    Given the animation "My text pop" has these versions:
      | version | words  |
      | 1       | First  |
      | 2       | Second |
      | 3       | Third  |

  @screen @17/put-version-back
  Scenario: Put an old one back
    Given I have the animation "My text pop" open
    When I press "Earlier versions"
    And I choose "Version 1"
    Then the preview shows "First"
    And the preview shows "Third"
    And the lines that putting it back would change are marked
    When I press "Play"
    Then version 1 and version 3 are both playing
    When I press "Put version 1 back"
    Then I am told "Version 1 is back in the editor"
    And I am told "Save puts it on your stream."
    And "HTML" has the words "First"
    And the page says "The stream keeps the last version until you save"

  @screen @animations/version-back-over-typing
  Scenario: I am asked first when I have typed something
    Given I have the animation "My text pop" open
    When I type "Mine" in "HTML"
    And I press "Earlier versions"
    And I choose "Version 1"
    And I press "Put version 1 back"
    Then I am asked "Put version 1 back over what you typed?"
    When I press the key "Esc"
    And I open the animation "My text pop"
    Then "HTML" has the words "Mine"

  @screen @animations/no-earlier-versions
  Scenario: There are none yet
    Given I have the animation "My name bar" open
    When I press "Earlier versions"
    Then the page says "No earlier versions yet"

  @core @animations/version-back-on-stream
  Scenario: Only saving makes a version, and they go when the animation goes
    Given "!pop" plays the animation "My text pop"
    When I rename the animation "My text pop" to "Pop"
    And I change the animation "Pop" to have:
      | what   | is   |
      | Folder | Cosy |
    Then the animation "Pop" has 2 earlier versions
    When I save the animation "Pop" with "First"
    And Kettle_Kat says "!pop" in chat
    Then viewers see "First"
    And the animation "Pop" has these versions:
      | version | words  |
      | 1       | First  |
      | 2       | Second |
      | 3       | Third  |
      | 4       | First  |
    When I type "Mine" in the animation "Pop"
    And I delete the animation "Pop"
    Then nothing of the animation "Pop" is kept on my computer

  @core @animations/last-twenty-kept
  Scenario: The last 20 are kept
    Given I have the animation "My name bar"
    When I save the animation "My name bar" 20 times
    Then the animation "My name bar" has 20 earlier versions
    When I save the animation "My name bar" 1 time
    Then the animation "My name bar" has 20 earlier versions
    And the oldest version of the animation "My name bar" is gone
