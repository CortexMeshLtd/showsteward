Feature: Mistakes in an animation, and checks before my viewers see it

  Background:
    Given I have the animation "My text pop", with:
      | what  | is              |
      | Words | Welcome, {user} |

  @screen @17/mistake-is-named
  Scenario: A mistake is named, with its line and why
    Given I have the animation "My text pop" open
    When I type "<script></script>" in "HTML, line 5"
    Then the page says:
      | words                                |
      | 1 problem to fix before you can save |
      | HTML, line 5                         |
      | Scripts can't be used in this HTML.  |
    And the preview shows "Welcome, mossy_owl"
    And I can't press "Save"
    And I can't press "Test in OBS"
    When I press "HTML, line 5"
    Then the keyboard is on "HTML, line 5"
    When I type "Hello" in "HTML, line 5"
    Then the page says "No problems"
    And I can press "Save"

  @core @animations/mistakes-never-saved
  Scenario Outline: What can't be in an animation never reaches my stream
    Given "!pop" plays the animation "My text pop"
    When I save the animation "My text pop" with "<this>" in it
    Then I am told which line is wrong
    When Kettle_Kat says "!pop" in chat
    Then viewers see "Welcome, Kettle_Kat"

    Examples:
      | this                                   |
      | a script                               |
      | something that runs when it is clicked |
      | a picture from the internet            |
      | a font from the internet               |
      | another web page                       |

  @screen @17/checks-before-stream
  Scenario: It is tried with a very long name and a large amount
    Given I have the animation "My text pop" open
    When I type "{user} gave {amount}" in "HTML"
    And I choose "Checks"
    Then the page says:
      | words                                               |
      | xX_TheLegendaryDiamondMiner_2009_Xx gave £12,345.67 |
      | Words always fit                                    |
      | Play it to find out                                 |
    When I watch it play smoothly
    Then "Smooth" says how many frames a second it had
    When I make its words far too big, with nothing to shrink them
    Then the page says "Some words don't fit"
    When I press "Save"
    Then I am told "Saved"

  @screen @animations/flashing-is-found
  Scenario Outline: It is watched for flashing
    Given the animation "My text pop" fills the screen and flashes <times> times in a second
    And I have the animation "My text pop" open
    When I choose "Checks"
    Then the page says "<words>"

    Examples:
      | times | words               |
      | 3     | No flashing         |
      | 4     | It flashes strongly |
