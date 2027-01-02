Feature: A bigger alert for a bigger amount

  @screen @5/variations-by-amount
  Scenario: Making an alert's first sizes
    When I open the cheer alert
    Then "Sizes for bigger cheers" says "None yet, so every cheer is the same"
    When I press "Change…" on "Sizes for bigger cheers"
    And I press "Add a size"
    And I set "Line 1: amount" to "1,000"
    And I press "Add a size"
    And I set "Line 2: lowest amount" to "100"
    And I press "Add a size"
    Then the cheer alert has the sizes "1,000 or more, 100 to 999, 1 to 99"
    When I type "250" in "Try an amount"
    Then the page says "uses line 2: 100 to 999"
    When I press "Cheer" on "the path"
    Then "Sizes for bigger cheers" says "3 sizes: 1 to 99, 100 to 999, and 1,000 or more"
    When I open "Advanced"
    Then the list "Checks" has:
      | card  |
      | Sizes |
    And "Sizes" says "3 amount ranges, from 1 to 1,000 bits or more"
    And I can press "Edit sizes"

  @screen @5/reorder-variations
  Scenario: Moving sizes, taking one out, and two that overlap
    Given the cheer alert has the sizes "1,000 or more, 100 to 999, 1 to 99"
    And I have the sizes of the cheer alert open
    When I move "1 to 99" above "100 to 999"
    And I go to another page and come back
    Then the cheer alert has the sizes "1,000 or more, 1 to 99, 100 to 999"
    When I go to "Move line 3" with the keyboard
    And I press the key "Up"
    And I go to another page and come back
    Then the cheer alert has the sizes "1,000 or more, 100 to 999, 1 to 99"
    When I press "Remove" on "100 to 999"
    And I go to another page and come back
    Then the cheer alert has the sizes "1,000 or more, 1 to 99"
    When I set "Line 2: highest amount" to ""
    And I type "1500" in "Try an amount"
    Then the page says "alexplays cheering 1,500 bits fits line 1 and line 2. Line 1 is higher, so it wins."

  @screen @5/alert-menu-variation-counts
  Scenario: Going from one alert's sizes to another's, and typing a big amount
    Given the cheer alert has the sizes "1,000 or more, 100 to 999, 1 to 99"
    And I have the sizes of the cheer alert open
    When I press "Alert: Cheer (3)"
    Then the alert menu has:
      | Alert           | Sizes |
      | Cheer           | 3     |
      | Gift subs       | None  |
      | Resub           | None  |
      | Subscription    | None  |
      | Donation        | None  |
      | Membership      | None  |
      | Shop order      | None  |
      | Gift to chat    | None  |
      | Commission      | None  |
      | Watch streak    | None  |
      | Mod anniversary | None  |
      | Power-up        | None  |
    When I choose "Resub"
    And I press "Alert: Resub"
    Then the alert menu is as it was
    When I choose "Cheer"
    Then "Line 1: amount" has the words "1,000"
    When I go to "Line 1: amount" with the keyboard
    Then "Line 1: amount" has the words "1000"
    When I set "Line 2: lowest amount" to "1200"
    Then the page says "Size 2: the lowest amount is above the highest."
    And the cheer alert is as I left it

  @screen @alerts/twenty-sizes-at-most
  Scenario: Twenty sizes is the most
    Given the cheer alert has 20 sizes
    When I open the sizes of the cheer alert
    Then I can't press "Add a size"
