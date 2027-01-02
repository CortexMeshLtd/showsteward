Feature: Which alert plays for what

  @core @alerts/what-sets-off-an-alert
  Scenario Outline: What sets off an alert, and only one
    Given the hype train alert is on
    And Ko-fi is connected
    When <what happens>
    Then <what plays>
    And 0 alerts are waiting

    Examples:
      | what happens                                   | what plays                            |
      | Kettle_Kat shares a watch streak of 4 streams  | no alert plays                        |
      | Kettle_Kat shares a watch streak of 5 streams  | Kettle_Kat's watch streak alert plays |
      | Kettle_Kat shares a watch streak of 20 streams | Kettle_Kat's watch streak alert plays |
      | a hype train starts                            | the hype train alert plays            |
      | a hype train is at level 3                     | no alert plays                        |
      | a hype train ends                              | the hype train alert plays            |
      | OtherStreamer raids me with 1 viewer           | OtherStreamer's raid alert plays      |
      | Kettle_Kat cheers 1 bits                       | Kettle_Kat's cheer alert plays        |
      | Kettle_Kat donates £0.01 on Ko-fi              | Kettle_Kat's donation alert plays     |
      | Kettle_Kat gifts 1 sub                         | Kettle_Kat's gift alert plays         |
      | Kettle_Kat gifts 5 subs                        | Kettle_Kat's gift alert plays         |
      | Kettle_Kat gifts 100 subs                      | Kettle_Kat's gift alert plays         |

  @core @alerts/only-from-an-amount
  Scenario Outline: An alert that only plays from an amount
    Given the <alert> alert has:
      | what      | is      |
      | Only from | <least> |
    And Ko-fi is connected
    When <what happens>
    Then <what plays>

    Examples:
      | alert    | least     | what happens                          | what plays                        |
      | raid     | 2 viewers | OtherStreamer raids me with 1 viewer  | no alert plays                    |
      | raid     | 2 viewers | OtherStreamer raids me with 2 viewers | OtherStreamer's raid alert plays  |
      | cheer    | 100 bits  | Kettle_Kat cheers 99 bits             | no alert plays                    |
      | cheer    | 100 bits  | Kettle_Kat cheers 100 bits            | Kettle_Kat's cheer alert plays    |
      | donation | £2.50     | Kettle_Kat donates £2.49 on Ko-fi     | no alert plays                    |
      | donation | £2.50     | Kettle_Kat donates £2.50 on Ko-fi     | Kettle_Kat's donation alert plays |
      | donation | £2.50     | Kettle_Kat donates US$1.00 on Ko-fi   | Kettle_Kat's donation alert plays |

  @core @alerts/size-that-fits-first
  Scenario Outline: The first size that fits is the one that plays, and Try an amount says so
    Given the cheer alert has the sizes "<sizes>"
    And the cheer alert has:
      | what      | is      |
      | Only from | <least> |
    When I try <bits> bits on the cheer alert
    Then I am told "<words>"
    When Kettle_Kat cheers <bits> bits
    Then the size that plays is "<size>"

    Examples:
      | sizes                               | least    | bits  | words                                                   | size           |
      | none                                | any      | 50    | There are no sizes, so the main alert plays.            | the main alert |
      | 100 or more                         | any      | 50    | Nothing fits, so the main alert plays.                  | the main alert |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 5     | Nothing fits, so the main alert plays.                  | the main alert |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 10    | Uses line 3: 10 to 99                                   | 10 to 99       |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 99    | Uses line 3: 10 to 99                                   | 10 to 99       |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 100   | Uses line 2: 100 to 999                                 | 100 to 999     |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 999   | Uses line 2: 100 to 999                                 | 100 to 999     |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 1000  | Uses line 1: 1,000 or more                              | 1,000 or more  |
      | 1,000 or more, 100 to 999, 10 to 99 | any      | 50000 | Uses line 1: 1,000 or more                              | 1,000 or more  |
      | 100 or more, 1,000 or more          | any      | 1500  | Uses line 1: 100 or more                                | 100 or more    |
      | 10 or more                          | 100 bits | 50    | Cheer alerts play only from 100 bits, so nothing plays. | nothing        |

  @core @alerts/sizes-follow-my-currency
  Scenario: A donation in a currency that isn't mine, and changing mine
    Given Ko-fi is connected
    And "Your currency" is set to "Pounds (£)"
    And the donation alert has the sizes "£50.00 or more"
    When Kettle_Kat donates US$80 on Ko-fi
    Then the size that plays is "the main alert"
    When I set "Your currency" to "Euros (€)"
    Then the donation alert has the sizes "€50.00 or more"
